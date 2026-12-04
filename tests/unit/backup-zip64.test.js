import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {writeReadableZip, inspectReadableZip, requireBackupSpace} from '../../shared/backup-zip.js';

const password = 'Test-only-backup-password-123';

test('backup space preflight rejects an impossible archive before writing', () => {
  assert.throws(() => requireBackupSpace(os.tmpdir(), Number.MAX_SAFE_INTEGER), {code: 'ENOSPC'});
});

test('ZIP64 directory records can be read and inconsistent offsets are rejected', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-zip64-small-'));
  try {
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'data', 'collection.json'), '{}');
    const archive = path.join(root, 'archive.zip');
    const written = [];
    writeReadableZip(root, archive, password, undefined, (done, total) => written.push([done, total]));
    const small = fs.readFileSync(archive);
    const end = Buffer.from(small.subarray(-22));
    const position = small.length - 22;
    const end64 = Buffer.alloc(56);
    end64.writeUInt32LE(0x06064b50, 0);
    end64.writeBigUInt64LE(44n, 4);
    end64.writeUInt16LE(51, 12);
    end64.writeUInt16LE(51, 14);
    end64.writeBigUInt64LE(BigInt(end.readUInt16LE(8)), 24);
    end64.writeBigUInt64LE(BigInt(end.readUInt16LE(10)), 32);
    end64.writeBigUInt64LE(BigInt(end.readUInt32LE(12)), 40);
    end64.writeBigUInt64LE(BigInt(end.readUInt32LE(16)), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(position), 8);
    locator.writeUInt32LE(1, 16);
    end.writeUInt16LE(0xffff, 8);
    end.writeUInt16LE(0xffff, 10);
    end.writeUInt32LE(0xffffffff, 12);
    end.writeUInt32LE(0xffffffff, 16);
    const zip64 = Buffer.concat([small.subarray(0, -22), end64, locator, end]);
    fs.writeFileSync(archive, zip64);
    const verified = [];
    assert.equal(inspectReadableZip(archive, null, password, (done, total) => verified.push([done, total])).encrypted, true);
    assert.deepEqual(written.at(-1), verified.at(-1));
    assert.equal(written.at(-1)[0], written.at(-1)[1]);
    assert.deepEqual(written[0], [0, written.at(-1)[1]]);
    assert.deepEqual(verified[0], written[0]);
    zip64.writeBigUInt64LE(2n ** 60n, position + 48);
    fs.writeFileSync(archive, zip64);
    assert.throws(() => inspectReadableZip(archive, null, password), /ZIP64/);
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});

test('large AES ZIP64 writes and verifies a 4 GiB entry and following 64-bit offset', {skip: process.env.WCM_TEST_LARGE_BACKUP !== '1'}, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-zip64-large-'));
  try {
    fs.mkdirSync(path.join(root, 'data'));
    fs.mkdirSync(path.join(root, 'images'));
    fs.writeFileSync(path.join(root, 'data', 'collection.json'), '{}');
    const file = path.join(root, 'images', 'a-large.bin');
    fs.closeSync(fs.openSync(file, 'wx'));
    fs.truncateSync(file, 2 ** 32);
    fs.writeFileSync(path.join(root, 'images', 'z-last.bin'), 'last entry');
    const archive = path.join(root, 'archive.zip');
    const written = writeReadableZip(root, archive, password);
    assert.ok(written.bytes > 2 ** 32);
    assert.equal(written.bytes, fs.statSync(archive).size);
    assert.deepEqual(inspectReadableZip(archive, null, password), written);
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});
