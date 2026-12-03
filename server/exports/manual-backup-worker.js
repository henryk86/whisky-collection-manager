/** CPU-intensive ZIP creation and verification, isolated from the HTTP event loop. */
import {workerData} from 'node:worker_threads';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';

const {source, destination, password} = workerData;
writeReadableZip(source, destination, password);
inspectReadableZip(destination, null, password);
