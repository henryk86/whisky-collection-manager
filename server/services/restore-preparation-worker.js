/** Isolated, cancellable restore preparation. This worker never replaces live directories. */
import fs from 'node:fs';
import path from 'node:path';
import {parentPort, workerData} from 'node:worker_threads';
import {inspectReadableZip, writeReadableZip} from '../../shared/backup-zip.js';
import {fileDigest, validatePreview} from '../storage/restore-validation.js';
import {emptyWarehouse} from '../storage/warehouse-store.js';
import {RESTORE_FOLDERS} from '../storage/restore-transaction.js';
import {ensureDurableDirectory, writeDurableFile, syncDirectory} from '../../shared/durable-files.js';

/**
 * Prepares restored stores and an authenticated safety archive without touching live data.
 * A parent-requested worker termination is safe at every point in this function.
 * @return {void} Posts progress and verified output to the parent thread.
 */
function prepare() {
  const {root, fresh, archive, digest, password, backupDirectory, safetyPath, safetyPassword} = workerData;
  parentPort.postMessage({phase: 'extracting'});
  if (fileDigest(archive) !== digest) throw Object.assign(new Error('Restore archive changed after preview'), {code: 'restorePreviewChanged'});
  inspectReadableZip(archive, fresh, password);
  if (fileDigest(archive) !== digest) throw Object.assign(new Error('Restore archive changed after preview'), {code: 'restorePreviewChanged'});
  for (const name of RESTORE_FOLDERS) ensureDurableDirectory(path.join(fresh, name));
  const warehouseFile = path.join(fresh, 'data', 'warehouse.json');
  if (!fs.existsSync(warehouseFile)) writeDurableFile(warehouseFile, JSON.stringify(emptyWarehouse(), null, 2) + '\n');
  const userFile = path.join(fresh, 'data', 'user.json');
  if (!fs.existsSync(userFile)) writeDurableFile(userFile, fs.readFileSync(path.join(root, 'data', 'user.json')));
  const summary = validatePreview(fresh, {writeMigrated: true});
  parentPort.postMessage({phase: 'safety-backup'});
  ensureDurableDirectory(backupDirectory);
  const temporary = `${safetyPath}.part`;
  try {
    writeReadableZip(root, temporary, safetyPassword);
    inspectReadableZip(temporary, null, safetyPassword);
    fs.renameSync(temporary, safetyPath);
    syncDirectory(backupDirectory);
  } finally {fs.rmSync(temporary, {force: true});}
  parentPort.postMessage({phase: 'ready', summary});
}

try {prepare();}
catch (error) {parentPort.postMessage({phase: 'failed', message: error.message, code: error.code});}
