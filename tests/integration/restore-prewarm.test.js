import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';

test('restore waits for an open prewarm image and safely rejects persistent rename locks', {timeout: 30000}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-restore-prewarm-'));
  const control = path.join(root, 'control');
  const password = 'SicheresTestpasswort-2026-mindestens-14!';
  const token = 'a'.repeat(64);
  Object.assign(process.env, {
    WHISKY_DATA_DIR: root, BACKUP_CONTROL_DIR: control, BACKUP_ADMIN_TOKEN: token,
    HTTP_ENABLED: 'true', HTTPS_ENABLED: 'false',
  });
  delete process.env.BACKUP_ADMIN_TOKEN_FILE;
  let server;
  let pausePhotoPrewarm;
  let releaseRead;
  let applying;
  let reading = false;
  const released = new Promise(resolve => {releaseRead = resolve;});
  try {
    fs.mkdirSync(control);
    fs.writeFileSync(path.join(control, 'backup-zip-password'), password);
    const {createServer} = await import('../../server/app.js');
    const photoVariants = await import('../../server/http/photo-variants.js');
    pausePhotoPrewarm = photoVariants.pausePhotoPrewarm;
    server = createServer({prewarmPhotos: true, prepareAssets: false});
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (endpoint, options = {}) => fetch(base + endpoint, {
      ...options, headers: {'X-Backup-Admin-Token': token, ...options.headers},
    });

    const post = (endpoint, body) => request(endpoint, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    });
    const archive = path.join(control, 'restore.zip');
    writeReadableZip(root, archive, password);
    const upload = await request('/api/backups/import-zip', {
      method: 'POST', headers: {'Content-Type': 'application/zip', 'X-Backup-Zip-Password': encodeURIComponent(password)},
      body: fs.readFileSync(archive),
    });
    assert.equal(upload.status, 201);
    const {id} = await upload.json();
    const apply = () => post(`/api/backups/import-zip/${id}/apply`, {acknowledge: true, password});
    const created = await post('/api/bottlings', {name: 'Existing collection', firstBottle: {inventoryNumber: '000101'}});
    assert.equal(created.status, 201);
    const {bottle} = await created.json();
    const png = await sharp({create: {width: 32, height: 32, channels: 3, background: 'gold'}}).png().toBuffer();
    const photo = await post(`/api/bottles/${bottle.id}/photos`, {image: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(photo.status, 201);
    const filename = path.join(root, (await photo.json()).path);
    const readFile = fsp.readFile;
    let signalRead;
    const readStarted = new Promise(resolve => {signalRead = resolve;});
    const readMock = t.mock.method(fsp, 'readFile', async (file, ...args) => {
      if (String(file) !== filename) return readFile(file, ...args);
      const handle = await fsp.open(file, 'r');
      reading = true;
      signalRead();
      try {
        await released;
        return await handle.readFile();
      } finally {
        await handle.close();
        reading = false;
      }
    });
    // The timer is unref'ed; a bounded, referenced wait also avoids hanging
    // when the image decoder or prewarming fails to start.
    await Promise.race([readStarted, delay(10000, null, {ref: false}).then(() => assert.fail('prewarm did not open the image'))]);
    const rename = fs.renameSync;
    let attempts = 0;
    let lockedDuringRename = false;
    const renameMock = t.mock.method(fs, 'renameSync', (source, destination) => {
      if (source === path.join(root, 'images')) {
        attempts++;
        lockedDuringRename ||= reading;
        throw Object.assign(Error('simulated Windows directory lock'), {code: 'EPERM', syscall: 'rename'});
      }
      return rename(source, destination);
    });
    const warning = t.mock.method(console, 'warn', () => {});
    applying = apply();
    let blocked = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await request('/api/collection');
      const body = await response.json();
      if (response.status === 503 && body.errorCode === 'api.errors.restoreInProgress') {
        blocked = true;
        break;
      }
      await delay(20);
    }
    assert.ok(blocked, 'restore should reserve exclusive access while prewarming drains');
    assert.equal(attempts, 0, 'restore must not rename a directory with its own image file still open');
    releaseRead();
    const rejected = await applying;
    assert.equal(rejected.status, 409);
    assert.equal((await rejected.json()).errorCode, 'api.errors.restoreDirectoryLocked');
    assert.equal(lockedDuringRename, false);
    assert.equal(attempts, 6);
    assert.equal(warning.mock.callCount(), 1);
    renameMock.mock.restore();
    readMock.mock.restore();
    warning.mock.restore();
    assert.deepEqual(fs.readFileSync(filename), png);
    assert.equal((await (await request('/api/collection')).json()).bottlings.length, 1);
    const safety = fs.readdirSync(path.join(root, 'backups')).filter(name => /^pre-restore-.*\.zip$/.test(name));
    assert.equal(safety.length, 1);
    assert.ok(inspectReadableZip(path.join(root, 'backups', safety[0]), null, password).files >= 4);
    const restored = await apply();
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).applied, true);
    assert.equal((await (await request('/api/collection')).json()).bottlings.length, 0);
    assert.equal(fs.existsSync(filename), false);
    assert.equal(fs.existsSync(path.join(root, '.restore-transaction.json')), false);
  } finally {
    releaseRead();
    await applying?.catch(() => {});
    t.mock.restoreAll();
    await pausePhotoPrewarm?.();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, {recursive: true, force: true});
  }
});
