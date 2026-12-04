/** CPU-intensive ZIP creation and verification, isolated from the HTTP event loop. */
import {workerData, parentPort} from 'node:worker_threads';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';

const {source, destination, password} = workerData;

/**
 * Reports actual work at most twice a second, plus phase boundaries.
 * @param {string} phase Current preparation stage.
 * @return {import('../../shared/backup-zip.js').BackupProgress} Progress callback.
 */
function reporter(phase) {
  let last = 0;
  return (processed, total) => {
    const now = Date.now();
    if (processed === 0 || processed === total || now - last >= 500) {
      last = now;
      parentPort.postMessage({phase, processed, total});
    }
  };
}

try {
  writeReadableZip(source, destination, password, undefined, reporter('encrypting'));
  inspectReadableZip(destination, null, password, reporter('verifying'));
} catch (error) {
  if (error.code === 'ENOSPC') parentPort.postMessage({error: 'space'});
  throw error;
}
