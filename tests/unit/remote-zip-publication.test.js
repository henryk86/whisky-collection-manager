import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {publishRemoteZip, listPublishedRemoteZips, deletePublishedRemoteZip, verifyDownloadedRemoteZip} from '../../worker/remote-zip-publication.js';

const repo = 'test:backups';
const filename = 'whisky-backup-2026-12-15T00-00-00-000-deadbeef.zip';
const archive = `${repo}/${filename}`;
const marker = `${archive}.complete.json`;
const pattern = /^whisky-backup-.*\.zip$/;

function fixture({hashes = true, fault = () => {}} = {}) {
  const objects = new Map();
  const calls = [];
  const command = async args => {
    calls.push(args);
    const [operation, ...rest] = args;
    fault(args, objects);
    if (operation === 'copyto') {
      objects.set(rest[1], fs.readFileSync(rest[0]));
    } else if (operation === 'moveto') {
      objects.set(rest[1], objects.get(rest[0]));
      objects.delete(rest[0]);
    } else if (operation === 'lsjson') {
      const metadata = (name, data) => ({Name: name.slice(repo.length + 1), IsDir: false, Size: data.length,
        ...(hashes ? {Hashes: {'SHA-256': crypto.createHash('sha256').update(data).digest('hex')}} : {}), });
      if (rest.includes('--stat')) return JSON.stringify(metadata(rest.at(-1), objects.get(rest.at(-1))));
      return JSON.stringify([...objects].map(([name, data]) => metadata(name, data)));
    } else if (operation === 'hashsum') {
      return `${crypto.createHash('sha256').update(objects.get(rest[1])).digest('hex')}  ${filename}\n`;
    } else if (operation === 'cat') {
      return objects.get(rest[0]).toString('utf8');
    } else if (operation === 'deletefile') {
      objects.delete(rest[0]);
    } else throw new Error('Unexpected operation');
    return '';
  };
  return {objects, calls, command};
}

async function withArchive(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-remote-'));
  const file = path.join(root, filename);
  fs.writeFileSync(file, 'verified encrypted archive');
  try {await fn(file);} finally {fs.rmSync(root, {recursive: true, force: true});}
}

test('publishes, lists and restores only a verified remote object, then removes archive and marker', async () => {
  await withArchive(async file => {
    const {command, objects, calls} = fixture();
    objects.set(`${repo}/whisky-backup-old.zip`, Buffer.from('old archive'));
    await publishRemoteZip(command, repo, file);
    assert.equal(objects.has(`${archive}.part`), false);
    assert.ok(objects.has(marker));
    const listed = await listPublishedRemoteZips(command, repo, pattern);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].name, filename);
    assert.equal(listed[0].publicationVersion, 1);
    assert.equal(calls.some(args => args[0] === 'hashsum'), false);
    await verifyDownloadedRemoteZip(file, listed[0]);
    fs.writeFileSync(file, 'x'.repeat(listed[0].size));
    await assert.rejects(verifyDownloadedRemoteZip(file, listed[0]), {backupJobCode: 'backup.errors.remoteVerificationFailed'});
    await deletePublishedRemoteZip(command, repo, filename);
    assert.equal(objects.has(archive), false);
    assert.equal(objects.has(marker), false);
    assert.equal(objects.has(`${repo}/whisky-backup-old.zip`), true);
  });
});

test('no backend hash triggers one streamed final digest verification', async () => {
  await withArchive(async file => {
    const {command, calls} = fixture({hashes: false});
    await publishRemoteZip(command, repo, file);
    assert.deepEqual(calls.filter(args => args[0] === 'hashsum'), [['hashsum', 'sha256', archive, '--download']]);
  });
});

for (const stage of ['copy', 'move', 'hash', 'marker']) {
  test(`remote failure at ${stage} never exposes an unconfirmed archive`, async () => {
    await withArchive(async file => {
      const {command, objects} = fixture({hashes: false, fault(args, objects) {
        if (stage === 'copy' && args[0] === 'copyto') {objects.set(`${archive}.part`, Buffer.from('partial')); throw new Error('interrupted');}
        if (stage === 'move' && args[0] === 'moveto') {objects.set(archive, Buffer.from('partial')); throw new Error('interrupted');}
        if (stage === 'hash' && args[0] === 'hashsum') objects.set(archive, Buffer.alloc(objects.get(archive).length));
        if (stage === 'marker' && args[0] === 'copyto' && args[2] === marker) {objects.set(marker, Buffer.from('{')); throw new Error('interrupted');}
      }});
      await assert.rejects(publishRemoteZip(command, repo, file));
      assert.deepEqual(await listPublishedRemoteZips(command, repo, pattern), []);
      assert.ok([...objects.keys()].every(name => name.startsWith(archive)));
    });
  });
}

test('mismatched and missing markers, changed archive sizes and failed deletion are safe', async () => {
  await withArchive(async file => {
    const {command, objects} = fixture({fault(args) {if (args[0] === 'deletefile' && args[1] === archive) throw new Error('locked');}});
    await publishRemoteZip(command, repo, file);
    await assert.rejects(deletePublishedRemoteZip(command, repo, filename));
    assert.ok(objects.has(marker));
    const valid = objects.get(marker);
    objects.set(marker, Buffer.from(JSON.stringify({...JSON.parse(valid), filename: 'other.zip'})));
    assert.deepEqual(await listPublishedRemoteZips(command, repo, pattern), []);
    objects.set(marker, valid);
    objects.set(archive, Buffer.from('short'));
    assert.deepEqual(await listPublishedRemoteZips(command, repo, pattern), []);
    objects.delete(marker);
    assert.deepEqual(await listPublishedRemoteZips(command, repo, pattern), []);
  });
});

test('ambiguous duplicate remote names fail closed before retention', async () => {
  const listing = JSON.stringify([{Name: filename, Size: 100}, {Name: filename, Size: 100}]);
  await assert.rejects(listPublishedRemoteZips(async () => listing, repo, pattern), {backupJobCode: 'backup.errors.invalidRcloneListing'});
});

test('remote cancellation removes only the unpublished partial object', async () => {
  await withArchive(async file => {
    const {command, objects} = fixture({fault(args, objects) {
      if (args[0] === 'copyto') {
        objects.set(`${archive}.part`, Buffer.from('partial'));
        throw new DOMException('Cancel', 'AbortError');
      }
    }});
    const old = `${repo}/old.zip`;
    objects.set(old, Buffer.from('keep'));
    await assert.rejects(publishRemoteZip(command, repo, file, {check() {}, command}), {name: 'AbortError'});
    assert.deepEqual([...objects.keys()], [old]);
  });
});
