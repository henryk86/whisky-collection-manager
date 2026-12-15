import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {createPhotoDiskCache} from '../../server/http/photo-disk-cache.js';
import {createBuildAssets} from '../../server/http/build-assets.js';

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-derived-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

test('photo derivatives survive a fresh cache instance, reject invalid keys and obey disk quotas', async t => {
  const dir = path.join(temporary(t), 'cache');
  const key = 'a'.repeat(64), other = 'b'.repeat(64), third = 'c'.repeat(64);
  const webp = Buffer.from('RIFF0000WEBP0000');
  const first = createPhotoDiskCache(dir, {maxBytes: 32, maxEntries: 2});
  await first.put(key, webp);
  const restarted = createPhotoDiskCache(dir, {maxBytes: 32, maxEntries: 2});
  assert.deepEqual(await restarted.get(key), webp);
  await restarted.put('../escape', webp);
  assert.equal(await restarted.get('../escape'), null);
  await restarted.put(other, webp);
  await restarted.put(third, webp);
  assert.equal(fs.readdirSync(dir).filter(name => name.endsWith('.webp')).length, 2);
  assert.ok(fs.readdirSync(dir).every(name => /^[a-f0-9]{64}\.webp$/.test(name)));
  assert.deepEqual(await restarted.get(third), webp);
});

test('build blobs preserve immutable bytes independently of live source and prune obsolete assets', t => {
  const root = temporary(t);
  const web = path.join(root, 'public'), shared = path.join(root, 'shared'), dir = path.join(root, 'cache');
  fs.mkdirSync(web); fs.mkdirSync(shared);
  fs.writeFileSync(path.join(web, 'index.html'), '<script type="module" src="/app.js"></script>');
  fs.writeFileSync(path.join(web, 'app.js'), 'export const original = true;');
  const build = createBuildAssets(web, shared, new Set(), {}, () => true, dir);
  const asset = build.assets.get('public/app.js');
  assert.equal('bytes' in asset, false);
  assert.equal(fs.readFileSync(asset.file, 'utf8'), 'export const original = true;');
  assert.ok(build.index.bytes.toString().includes(build.prefix + 'public/app.js'));
  fs.writeFileSync(path.join(web, 'app.js'), 'export const original = false;');
  assert.equal(fs.readFileSync(asset.file, 'utf8'), 'export const original = true;');
  const next = createBuildAssets(web, shared, new Set(), {}, () => true, dir);
  assert.notEqual(next.prefix, build.prefix);
  assert.equal(fs.readFileSync(next.assets.get('public/app.js').file, 'utf8'), 'export const original = false;');
  assert.equal(fs.existsSync(asset.file), false);
});

test('PDF branding assets are immutable and their changes affect the build identity', t => {
  const root = temporary(t);
  const web = path.join(root, 'public'), shared = path.join(root, 'shared'), dir = path.join(root, 'cache');
  fs.mkdirSync(web); fs.mkdirSync(shared);
  fs.mkdirSync(path.join(web, 'assets'));
  fs.writeFileSync(path.join(web, 'index.html'), '<script type="module" src="/app.js"></script>');
  const original = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H1"/></svg>';
  const changed = original.replace('H1', 'H2');
  const names = ['logo.svg', 'app-icon.svg'];
  for (const name of [...names, 'other.svg']) fs.writeFileSync(path.join(web, 'assets', name), original);
  const create = () => createBuildAssets(web, shared, new Set(), {}, () => true, dir);
  let build = create();
  assert.equal(build.assets.has('public/assets/other.svg'), false);
  for (const name of names) {
    const asset = build.assets.get(`public/assets/${name}`);
    assert.ok(asset, `The versioned PDF branding asset ${name} must be included in the build`);
    assert.equal(asset.type, 'image/svg+xml');
    assert.equal(fs.readFileSync(asset.file, 'utf8'), original);
    fs.writeFileSync(path.join(web, 'assets', name), changed);
    assert.equal(fs.readFileSync(asset.file, 'utf8'), original);
    const next = create();
    assert.notEqual(next.prefix, build.prefix);
    assert.equal(fs.readFileSync(next.assets.get(`public/assets/${name}`).file, 'utf8'), changed);
    build = next;
  }
});

test('persistent source identities survive restart, retain foreground entries and reject invalid references', async t => {
  const dir = path.join(temporary(t), 'cache');
  const webp = Buffer.from('RIFF0000WEBP0000');
  const blob = 'a'.repeat(64), source = 'b'.repeat(64), other = 'c'.repeat(64), broken = 'd'.repeat(64);
  const limits = {maxBytes: 32, maxEntries: 4};
  const first = createPhotoDiskCache(dir, limits);
  await first.put(blob, webp, {identity: source});
  assert.deepEqual(await first.getByIdentity(source), webp);
  // The background quota is 25.6 bytes, so it must not evict the foreground blob.
  await first.put(other, webp, {identity: other, evict: false});
  assert.equal(await first.getByIdentity(other), null);
  assert.deepEqual(await first.getByIdentity(source), webp);
  fs.writeFileSync(path.join(dir, `${broken}.ref`), 'invalid');
  const restarted = createPhotoDiskCache(dir, limits);
  assert.deepEqual(await restarted.getByIdentity(source), webp);
  assert.equal(await restarted.getByIdentity(broken), null);
  assert.equal(fs.existsSync(path.join(dir, `${broken}.ref`)), false);
});

test('unchanged build snapshots reuse the manifest; same-size changes and corrupt blobs are recaptured', t => {
  const root = temporary(t);
  const web = path.join(root, 'public'), shared = path.join(root, 'shared'), dir = path.join(root, 'cache');
  fs.mkdirSync(web); fs.mkdirSync(shared);
  fs.writeFileSync(path.join(web, 'index.html'), '<script type="module" src="/app.js"></script>');
  const script = path.join(web, 'app.js');
  fs.writeFileSync(script, 'export const x = 1;');
  const create = () => createBuildAssets(web, shared, new Set(), {}, () => true, dir);
  const cold = create();
  assert.equal(cold.stats.captured, 2);
  const warm = create();
  assert.equal(warm.prefix, cold.prefix);
  assert.equal(warm.stats.reused, 2);
  assert.equal(warm.stats.captured, 0);
  const original = fs.statSync(script);
  // Rename a replacement with the same size and preserved modification time.
  fs.writeFileSync(`${script}.tmp`, 'export const x = 2;');
  fs.utimesSync(`${script}.tmp`, original.atime, original.mtime);
  fs.renameSync(`${script}.tmp`, script);
  const changed = create();
  assert.notEqual(changed.prefix, warm.prefix);
  assert.equal(changed.stats.captured, 1);
  const file = changed.assets.get('public/app.js').file;
  fs.writeFileSync(file, 'export const x = 9;');
  const repaired = create();
  assert.equal(repaired.prefix, changed.prefix);
  assert.equal(repaired.stats.captured, 1);
  assert.equal(fs.readFileSync(repaired.assets.get('public/app.js').file, 'utf8'), 'export const x = 2;');
  fs.writeFileSync(path.join(dir, 'manifest-v1.json'), '{invalid');
  assert.equal(create().prefix, repaired.prefix);
});


test('locale snapshots replace formatted legacy blobs and reuse compact bytes on restart', t => {
  const root = temporary(t);
  const web = path.join(root, 'public'), shared = path.join(root, 'shared'), dir = path.join(root, 'cache');
  fs.mkdirSync(web); fs.mkdirSync(shared); fs.mkdirSync(dir);
  fs.mkdirSync(path.join(web, 'locales'));
  fs.writeFileSync(path.join(web, 'index.html'), '<script type="module" src="/app.js"></script>');
  fs.writeFileSync(path.join(web, 'app.js'), 'export const original = true;');
  const file = path.join(web, 'locales', 'de.json');
  const name = 'public/locales/de.json';
  const messages = {title: 'A  B', quoted: '"{name}"', newline: 'first\nsecond', unicode: 'Whisky \u00e4'};
  const formatted = JSON.stringify(messages, null, 2) + '\n';
  fs.writeFileSync(file, formatted);
  const identity = file => {
    const stat = fs.lstatSync(file, {bigint: true});
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  };

  const create = () => createBuildAssets(web, shared, new Set(), {}, () => true, dir);
  const first = create();
  const manifestFile = path.join(dir, 'manifest-v1.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  // Recreate a valid manifest entry written by a pre-compaction server.
  const digest = crypto.createHash('sha256').update(formatted).digest('hex');
  const legacy = path.join(dir, `${digest}.asset`);
  fs.writeFileSync(legacy, formatted);
  manifest.entries[name] = {source: `${file}\0${identity(file)}`, snapshot: identity(legacy), digest, size: Buffer.byteLength(formatted)};
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const migrated = create();
  assert.equal(migrated.stats.captured, 1);
  assert.equal(migrated.stats.reused, 2);
  assert.equal(migrated.prefix, first.prefix);
  const asset = migrated.assets.get(name);
  assert.equal(fs.readFileSync(asset.file, 'utf8'), JSON.stringify(messages));
  assert.deepEqual(JSON.parse(fs.readFileSync(asset.file, 'utf8')), messages);
  assert.equal(fs.readFileSync(file, 'utf8'), formatted);
  assert.equal(fs.existsSync(legacy), false);
  const warm = create();
  assert.equal(warm.stats.captured, 0);
  assert.equal(warm.stats.reused, 3);
  assert.equal(warm.prefix, migrated.prefix);
  fs.writeFileSync(file, JSON.stringify(messages, null, 4));
  const whitespace = create();
  assert.equal(whitespace.prefix, migrated.prefix);
  fs.writeFileSync(file, JSON.stringify({...messages, title: 'Changed'}, null, 2));
  assert.notEqual(create().prefix, migrated.prefix);
});
