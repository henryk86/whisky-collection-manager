import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {BACKUP_DIR, ROOT, IMAGE_DIR, DOCUMENT_DIR} from '../storage/paths.js';
import {collectionETag} from '../storage/collection-store.js';
import {warehouseETag, readWarehouse} from '../storage/warehouse-store.js';
import {getCollection} from './collection.js';
import {authorizeRequest} from './auth.js';
import {fail} from '../domain/errors.js';
import {insuranceInventory, insuranceEvidencePaths} from '../../shared/insurance-inventory.js';
import {planEvidenceZip, streamEvidenceZip} from '../exports/insurance-zip.js';
import {exportLocalization} from '../exports/localization.js';
import {attachmentDisposition} from '../http/response.js';

const MAX_REPORT_BYTES = 128 * 1024 * 1024;
const EXPIRY_MS = 15 * 60 * 1000;
/** @typedef {{id: string, report: string, timestamp: string, name: string, collection: string, warehouse: string, plan: ReturnType<typeof planEvidenceZip>, timer?: ReturnType<typeof setTimeout>}} PreparedExport */
/** @type {PreparedExport|null} */
let prepared = null;
let busy = false;

/**
 * Removes reports abandoned during a previous process lifetime. No original
 * media or backup archives are touched.
 */
export function cleanInsuranceExports() {
  for (const name of fs.readdirSync(BACKUP_DIR)) {
    if (/^\.insurance-report-[a-f0-9-]{36}\.pdf$/.test(name)) fs.rmSync(path.join(BACKUP_DIR, name), {force: true});
  }
}

/**
 * Rejects stale inventory snapshots rather than mixing a report with new media.
 * @param {string} collection Collection validator received from the client.
 * @param {string} warehouse Warehouse validator received from the client.
 */
function verifySnapshot(collection, warehouse) {
  if (collection !== collectionETag() || warehouse !== warehouseETag()) throw fail('Insurance inventory changed', 409, 'api.errors.insuranceSnapshotChanged');
}

/**
 * Resolves a persisted media reference only within its own private directory.
 * @param {string} relative Validated reference from the collection.
 * @param {string} base Allowed media directory.
 * @return {{file: string, size: number}} Canonical file and exact byte count.
 */
function media(relative, base) {
  try {
    const file = fs.realpathSync(path.resolve(ROOT, relative));
    if (!file.startsWith(fs.realpathSync(base) + path.sep)) throw Error('Invalid evidence path');
    const stat = fs.statSync(file);
    if (!stat.isFile() || !stat.size) throw Error('Missing evidence file');
    return {file, size: stat.size};
  } catch {
    throw fail('Missing insurance evidence', 404, 'api.errors.fileNotFoundOnServer');
  }
}

/**
 * Stages only the small PDF, not the multi-gigabyte archive. Raw request bytes
 * are bounded and written directly to a private temporary file.
 * @param {import('node:http').IncomingMessage} req Authenticated report upload.
 * @param {string} destination Fresh private file path.
 * @return {Promise<number>} Exact report size.
 */
async function receiveReport(req, destination) {
  if ((req.headers['content-type'] || '').split(';')[0].trim() !== 'application/pdf') throw fail('Expected PDF report', 415, 'api.errors.insuranceInvalidReport');
  if (Number(req.headers['content-length'] || 0) > MAX_REPORT_BYTES) throw fail('Report too large', 413, 'api.errors.requestIsTooLarge');
  const file = await fs.promises.open(destination, 'wx', 0o600);
  let size = 0;
  let signature = Buffer.alloc(0);
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_REPORT_BYTES) throw fail('Report too large', 413, 'api.errors.requestIsTooLarge');
      if (signature.length < 5) signature = Buffer.concat([signature, chunk.subarray(0, 5 - signature.length)]);
      await file.writeFile(chunk);
    }
    if (signature.toString('ascii') !== '%PDF-') throw fail('Invalid PDF report', 400, 'api.errors.insuranceInvalidReport');
    return size;
  } finally {await file.close();}
}

/**
 * Prepares a one-use, expiring download for the exact server-validated snapshot.
 * Original media paths and manifest data are taken from the server, never from
 * untrusted request paths. Only one export may occupy server resources at once.
 * @param {import('node:http').IncomingMessage} req PDF upload and snapshot headers.
 * @param {boolean} includeSamples Include nonempty sample bottles.
 * @param {boolean=} includeOpen Include opened bottles.
 * @return {Promise<{id: string, name: string}>} Download capability and filename.
 */
export async function prepareInsuranceExport(req, includeSamples, includeOpen = true) {
  if (busy || prepared) throw fail('Insurance export already active', 409, 'api.errors.insuranceExportBusy');
  const collection = String(req.headers['x-wcm-collection-etag'] || '');
  const warehouse = String(req.headers['x-wcm-warehouse-etag'] || '');
  const timestamp = String(req.headers['x-wcm-insurance-timestamp'] || '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) throw fail('Invalid report timestamp', 400, 'api.errors.insuranceInvalidReport');
  verifySnapshot(collection, warehouse);
  busy = true;
  const id = crypto.randomUUID();
  const report = path.join(BACKUP_DIR, `.insurance-report-${id}.pdf`);
  try {
    const reportSize = await receiveReport(req, report);
    authorizeRequest(req, new URL('/api/insurance/export', 'http://localhost'));
    verifySnapshot(collection, warehouse);
    const {rows} = insuranceInventory(getCollection(), readWarehouse(), includeSamples, includeOpen);
    /** @type {import('../exports/insurance-zip.js').EvidenceEntry[]} */
    const entries = [];
    const {t} = exportLocalization(String(req.headers['x-wcm-insurance-language'] || 'en'));
    const {reportName, paths} = insuranceEvidencePaths(rows, t);
    const name = `${t('exports.insurance.filename')}-${timestamp.slice(0, 10)}.zip`;
    const bottles = [];
    for (const row of rows) {
      const bottle = row.bottle;
      const archive = paths.get(bottle.id);
      const item = {directory: archive?.directory || null, bottleId: bottle.id, inventoryNumber: bottle.inventoryNumber, name: row.name, photos: [], documents: []};
      for (const [index, photo] of row.photos.entries()) {
        const name = archive.photos[index];
        entries.push({name, ...media(photo.path, IMAGE_DIR)});
        item.photos.push(name);
      }
      for (const [index, file] of row.files.entries()) {
        const name = archive.documents[index];
        const location = media(file.path, DOCUMENT_DIR);
        if (location.size !== file.size) throw fail('Invalid evidence size', 409, 'api.errors.invalidFileChecksum');
        entries.push({name, ...location, sha256: file.sha256});
        item.documents.push({name, originalName: file.name, purchaseEvidence: file.purchaseEvidence === true, sha256: file.sha256});
      }
      bottles.push(item);
    }
    const manifest = Buffer.from(JSON.stringify({timestamp, includeSamples, includeOpen, report: reportName, bottles}, null, 2));
    entries.push({name: reportName, file: report, size: reportSize}, {name: 'manifest.json', bytes: manifest, size: manifest.length});
    const plan = planEvidenceZip(entries);
    prepared = {id, report, timestamp, name, collection, warehouse, plan};
    prepared.timer = setTimeout(() => {
      if (prepared?.id !== id) return;
      prepared = null;
      try {fs.rmSync(report, {force: true});} catch (error) {console.error('Insurance report cleanup failed', error);}
    }, EXPIRY_MS);
    prepared.timer.unref();
    return {id, name};
  } catch (error) {
    fs.rmSync(report, {force: true});
    throw error;
  } finally {busy = false;}
}

/**
 * Discards the staged report before streaming begins.
 * @param {string} id Prepared export identifier.
 * @return {{cancelled: boolean}} Confirmed cleanup.
 */
export function cancelInsuranceExport(id) {
  if (!prepared || prepared.id !== id) throw fail('Insurance export expired', 404, 'api.errors.fileNotFound');
  fs.rmSync(prepared.report, {force: true});
  clearTimeout(prepared.timer);
  prepared = null;
  return {cancelled: true};
}

/**
 * Streams a ZIP64 attachment directly into the native browser download. The
 * HTTP length is known in advance; neither proxy nor browser needs to build a Blob.
 * @param {string} id One-use random download capability.
 * @param {import('node:http').ServerResponse} response Native download response.
 * @return {Promise<void>} Completes after the transfer or cleanup on disconnect.
 */
export async function downloadInsuranceExport(id, response) {
  if (!prepared || prepared.id !== id) throw fail('Insurance export expired', 404, 'api.errors.fileNotFound');
  const job = prepared;
  prepared = null;
  clearTimeout(job.timer);
  busy = true;
  try {
    verifySnapshot(job.collection, job.warehouse);
    response.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': attachmentDisposition(job.name),
      'Content-Length': job.plan.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    });
    await pipeline(Readable.from(streamEvidenceZip(job.plan, () => verifySnapshot(job.collection, job.warehouse))), response);
  } finally {
    busy = false;
    fs.rmSync(job.report, {force: true});
  }
}
