import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
