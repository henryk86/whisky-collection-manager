import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {authorizeBackupAdministrator} from './auth.js';
import {collectionETag} from '../storage/collection-store.js';
import {warehouseETag} from '../storage/warehouse-store.js';
import {fail} from '../domain/errors.js';

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {{id:string, owner:string|null, revision:string, child:import('node:child_process').ChildProcess, checked:number, finished:boolean, result?:unknown}} Check */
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
    else job.result = message;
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
