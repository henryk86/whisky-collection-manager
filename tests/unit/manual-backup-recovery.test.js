import test from 'node:test';
import assert from 'node:assert/strict';
import {readManualBackupRecovery, rememberManualBackup, newManualBackupRecovery, forgetManualBackup} from '../../public/js/features/backups/manual-recovery.js';

function setWindow(t, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {value, configurable: true});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else delete globalThis.window;
  });
}

test('manual backup recovery stores only an account-scoped correlation and handoff flag', t => {
  const items = new Map();
  setWindow(t, {sessionStorage: {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  }});
  const first = newManualBackupRecovery('admin');
  const second = newManualBackupRecovery('admin');
  assert.match(first.requestId, /^[a-f0-9]{32}$/);
  assert.notEqual(first.requestId, second.requestId);
  assert.deepEqual(Object.keys(first).sort(), ['handedOff', 'owner', 'requestId']);
  assert.equal(rememberManualBackup(first), true);
  assert.deepEqual(readManualBackupRecovery('admin'), first);
  assert.equal(readManualBackupRecovery('other'), null);
  assert.equal(readManualBackupRecovery(null), null);
  first.handedOff = true;
  assert.equal(rememberManualBackup(first), true);
  assert.equal(readManualBackupRecovery('admin').handedOff, true);
  rememberManualBackup(second);
  forgetManualBackup(first);
  assert.deepEqual(readManualBackupRecovery('admin'), second);
  forgetManualBackup(second);
  assert.equal(readManualBackupRecovery('admin'), null);
  items.set('wcm:manual-backup', JSON.stringify({requestId: '../path', owner: 'admin', handedOff: false}));
  assert.equal(readManualBackupRecovery('admin'), null);
  items.set('wcm:manual-backup', '{');
  assert.equal(readManualBackupRecovery('admin'), null);
});

test('manual backup can fall back to a reload confirmation when tab storage is unavailable', t => {
  setWindow(t, {get sessionStorage() {throw Error('Storage denied');}});
  assert.equal(readManualBackupRecovery(null), null);
  const record = newManualBackupRecovery(null);
  assert.equal(rememberManualBackup(record), false);
  assert.doesNotThrow(() => forgetManualBackup(record));
});
