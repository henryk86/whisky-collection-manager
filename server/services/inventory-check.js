import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {authorizeBackupAdministrator} from './auth.js';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../storage/paths.js';
import {unusedImageIdentity} from '../storage/unused-image.js';
import {collectionETag, read, runExclusive} from '../storage/collection-store.js';
import {warehouseETag, readWarehouse} from '../storage/warehouse-store.js';
import {fail} from '../domain/errors.js';

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {{id:string, owner:string|null, revision:string, child:import('node:child_process').ChildProcess, checked:number, finished:boolean, result?:{issues: Array<{code:string, path:string, imageId?:string, size?:number}>, sizes:{unused:number}, free:number}, identities?:Map<string,string>}} Check */
/** @type {Check|null} */
let current = null;

/** Combines both store incarnations to reject stale reports.
 * @return {string} Snapshot identifier.
 */
function revision() {
  return collectionETag() + warehouseETag();
}

/** Starts one bounded, read-only child process for the instance.
 * @param {Request} req Administrator request, or guest when login is disabled.
 * @param {boolean} deep Decode image pixels in addition to checking signatures.
 * @return {{id:string}} Opaque polling handle.
 */
export function startCheck(req, deep) {
  const owner = authorizeBackupAdministrator(req);
  if (current && !current.finished) throw fail('Check in progress', 409, 'api.errors.checkBusy');
  const initial = revision();
  const child = fork(new URL('./inventory-check-worker.js', import.meta.url), deep ? ['--deep'] : [], {
    execArgv: [], timeout: 3600000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  /** @type {Check} */
  const job = {id: randomUUID(), owner, revision: initial, child, checked: 0, finished: false};
  current = job;
  child.on('message', message => {
    if (typeof message === 'number') job.checked = message;
    else {
      const {identities, ...result} = /** @type {NonNullable<Check['result']> & {identities: Array<[string,string]>}} */ (message);
      job.identities = new Map(identities);
      job.result = result;
    }
  });
  child.once('error', () => {job.finished = true;});
  child.once('close', () => {
    job.finished = true;
    setTimeout(() => {if (current === job) current = null;}, 600000).unref();
  });
  return {id: job.id};
}

/** Checks ownership and snapshot freshness on every poll and cancellation.
 * @param {Request} req Current administrator request.
 * @param {string} id Polling handle.
 * @param {boolean=} cancel Stop the child and discard its report.
 * @return {{checked:number, result?:unknown}} Progress or final report.
 */
export function readCheck(req, id, cancel = false) {
  const owner = authorizeBackupAdministrator(req);
  const job = current;
  if (!job || job.id !== id || job.owner !== owner) throw fail('Unknown check', 404, 'api.errors.checkFailed');
  if (cancel || revision() !== job.revision) {
    if (!job.finished) job.child.kill('SIGKILL');
    current = null;
    if (!cancel) throw fail('Collection changed', 409, 'api.errors.checkChanged');
    return {checked: job.checked};
  }
  if (job.finished && !job.result) throw fail('Check failed', 500, 'api.errors.checkFailed');
  return {checked: job.checked, result: job.finished ? job.result : undefined};
}

/** Reject even case aliases or additional stored references outside the report's known fields.
 * @param {unknown} value Validated persisted record.
 * @param {string} target Normalized relative image path.
 * @return {boolean} Whether a stored field still points at this path.
 */
function referenced(value, target) {
  if (typeof value === 'string') return value.toLowerCase() === target;
  return Boolean(value && typeof value === 'object' && Object.values(value).some(child => referenced(child, target)));
}

/** Deletes one revalidated orphan from a completed, current administrator report.
 * @param {Request} req Administrator request.
 * @param {string} id Scan handle.
 * @param {string} imageId Opaque per-finding handle. No client file paths are accepted.
 * @return {Promise<{unused:number, free:number}>} Updated space figures.
 */
export function removeUnusedImage(req, id, imageId) {
  return runExclusive(() => {
    const owner = authorizeBackupAdministrator(req);
    const job = current;
    if (!job || !job.finished || !job.result || job.id !== id || job.owner !== owner) {
      throw fail('Unknown check', 404, 'api.errors.checkFailed');
    }
    const report = job.result;
    const row = report.issues.find(item => item.code === 'unused' && item.imageId === imageId);
    const identity = job.identities?.get(imageId);
    if (!row || !identity || job.revision !== revision() ||
        referenced(read(), row.path.toLowerCase()) || referenced(readWarehouse(), row.path.toLowerCase()) ||
        unusedImageIdentity(row.path) !== identity) {
      throw fail('Image or inventory changed', 409, 'api.errors.checkChanged');
    }
    fs.unlinkSync(path.join(ROOT, row.path));
    job.identities?.delete(imageId);
    report.issues.splice(report.issues.indexOf(row), 1);
    report.sizes.unused -= row.size || 0;
    const disk = fs.statfsSync(ROOT);
    report.free = disk.bavail * disk.bsize;
    return {unused: report.sizes.unused, free: report.free};
  });
}
