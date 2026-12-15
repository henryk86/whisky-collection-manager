import test from 'node:test';
import assert from 'node:assert/strict';
import {runCommand} from '../../worker/backup-worker.js';

test('backup command returns output and reports start failure', async () => {
  assert.match(await runCommand(process.execPath, ['-e', 'console.log("ok")']), /ok/);
  await assert.rejects(runCommand('wcm-missing-test-executable', []), {code: 'ENOENT'});
});

test('backup timeout remains a failure after graceful zero exit', {skip: process.platform === 'win32'}, async () => {
  await assert.rejects(runCommand(process.execPath, ['-e', 'process.on("SIGTERM", () => process.exit(0)); setInterval(()=>{},1000)'], {timeout: 500, grace: 1000}), error => {
    assert.equal(error.backupJobCode, 'backup.errors.commandTimeout');
    assert.match(error.backupDiagnostic, /Exit 0/);
    return true;
  });
});

test('backup timeout kills an unresponsive process after grace period', {skip: process.platform === 'win32'}, async () => {
  await assert.rejects(runCommand(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(()=>{},1000)'], {timeout: 500, grace: 100}), error => {
    assert.equal(error.backupJobCode, 'backup.errors.commandTimeout');
    assert.match(error.backupDiagnostic, /SIGKILL/);
    return true;
  });
});
