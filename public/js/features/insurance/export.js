import {insuranceInventory, evidenceKeys} from '../../domain/insurance.js';
import {currentLanguage, t} from '../../i18n/index.js';
import {httpResponseError} from '../../api.js';
import {TextPdf, wrapReportText} from './pdf.js';

/**
 * Fetches an authenticated, same-origin resource without external requests.
 * @param {string} url Local endpoint.
 * @param {RequestInit=} options Request options.
 * @return {Promise<Response>} Validated response.
 */
async function resource(url, options = {}) {
  const response = await fetch(url, {...options, credentials: 'same-origin', cache: 'no-store'});
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('wcm:auth-required'));
    let data = null;
    try {data = await response.json();} catch {}
    throw httpResponseError(response.status, data);
  }
  return response;
}

/**
 * Resolves only validated local original photo paths.
 * @param {string} path Stored image path.
 * @return {string} Same-origin media URL.
 */
function photoUrl(path) {
  if (!/^images\/[\w-]+\/[\w-]+\.(jpg|jpeg|png|webp|gif)$/i.test(path)) throw Error(t('insurance.exportFailed'));
  return `/${path}`;
}

/**
 * Formats a recorded purchase price without currency conversion.
 * @param {number} value Purchase price.
 * @param {string} currency ISO currency code.
 * @return {string} Localized purchase price.
 */
function amount(value, currency) {
  return new Intl.NumberFormat(currentLanguage(), {style: 'currency', currency}).format(value);
}

/**
 * Encodes a white-background photo thumbnail as JPEG.
 * @param {HTMLCanvasElement} canvas Rendered photograph.
 * @return {Promise<Blob>} JPEG thumbnail.
 */
function photoImage(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('insurance.exportFailed'))), 'image/jpeg', 0.92));
}

/**
 * Renders a missing Base-14 grapheme as a reusable monochrome glyph mask.
 * The PDF maps that glyph back to the original Unicode sequence for text extraction.
 * @param {string} character Unicode grapheme.
 * @param {boolean} bold Font weight.
 * @return {{width: number, height: number, left: number, bottom: number, advance: number, units: number, mask: Uint8Array}} Glyph metrics and packed one-bit mask.
 */
function renderGlyph(character, bold) {
  const units = 96;
  const font = `${bold ? 'bold ' : ''}${units}px Arial, sans-serif`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw Error(t('insurance.exportFailed'));
  ctx.font = font;
  const metrics = ctx.measureText(character);
  const left = Math.floor(-metrics.actualBoundingBoxLeft) - 2;
  const bottom = Math.floor(-metrics.actualBoundingBoxDescent) - 2;
  const top = Math.ceil(metrics.actualBoundingBoxAscent) + 2;
  const width = Math.max(1, Math.ceil(metrics.actualBoundingBoxRight) - left + 2);
  const height = Math.max(1, top - bottom);
  canvas.width = width; canvas.height = height;
  ctx.font = font;
  ctx.fillStyle = '#000';
  ctx.fillText(character, -left, top);
  const data = ctx.getImageData(0, 0, width, height).data;
  const stride = Math.ceil(width / 8);
  const mask = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= 128) mask[y * stride + (x >> 3)] |= 128 >> (x % 8);
    }
  }
  canvas.width = 1; canvas.height = 1;
  return {width, height, left, bottom, advance: metrics.width, units, mask};
}

/** Lays out native PDF text and original photographs in a paginated report. */
class Report {
  /**
   * Initializes a paginated A4 report with a fixed snapshot time.
   * @param {string} timestamp Snapshot creation time in ISO format.
   */
  constructor(timestamp) {
    this.timestamp = timestamp;
    this.pdf = new TextPdf();
    this.canvas = document.createElement('canvas');
    this.photoCanvas = document.createElement('canvas');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw Error(t('insurance.exportFailed'));
    this.ctx = ctx;
    this.page = 0;
    this.y = 0;
  }

  /**
   * Flushes the prior page and starts a new A4 page with repeated heading.
   * @return {Promise<void>} New page is ready to receive content.
   */
  async next() {
    if (this.page) await this.flush();
    this.page++;
    this.text(t('insurance.title'), 70, 82, 38, true);
    this.text(`${t('insurance.snapshot')}: ${this.timestamp}`, 70, 122, 24);
    this.text(`WCM | ${this.page}`, 70, 1705, 24);
    this.y = 185;
  }

  /**
   * Adds native PDF text using browser measurements for line layout.
   * @param {string} text Plain report content.
   * @param {number} x Horizontal position in logical pixels.
   * @param {number} y Top-origin baseline.
   * @param {number} size Font size in logical pixels.
   * @param {boolean=} bold Use the heading font.
   */
  text(text, x, y, size, bold = false) {
    this.ctx.font = `${bold ? 'bold ' : ''}${size}px Arial, sans-serif`;
    this.pdf.text(text, x, y, size, bold, value => this.ctx.measureText(value).width, renderGlyph);
  }

  /**
   * Appends one wrapped text paragraph and paginates without truncating long names.
   * @param {string} text Report content.
   * @param {boolean=} bold Use a heading weight.
   * @return {Promise<void>} Content placed on one or more pages.
   */
  async line(text, bold = false) {
    const ctx = this.ctx;
    const font = `${bold ? 'bold ' : ''}26px Arial, sans-serif`;
    ctx.font = font;
    for (const line of wrapReportText(text, 1100, value => ctx.measureText(value).width)) {
      if (this.y > 1630) {await this.next(); ctx.font = font;}
      this.text(line, 70, this.y, 26, bold);
      this.y += 36;
    }
  }

  /**
   * Adds an original-photo thumbnail, keeping the complete image visible.
   * @param {Blob} blob Original image bytes.
   * @return {Promise<void>} Photo placed without modifying the original.
   */
  async photo(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = this.photoCanvas;
    try {
      const scale = Math.min(540 / bitmap.width, 550 / bitmap.height);
      const w = bitmap.width * scale, h = bitmap.height * scale;
      try {
        if (this.y + h > 1620) await this.next();
        canvas.width = Math.max(1, Math.ceil(w));
        canvas.height = Math.max(1, Math.ceil(h));
        const ctx = canvas.getContext('2d', {alpha: false});
        if (!ctx) throw Error(t('insurance.exportFailed'));
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {bitmap.close();}
      this.pdf.image(await photoImage(canvas), canvas.width, canvas.height, 70, this.y, w, h);
      this.y += h + 45;
    } finally {
      // Safari can retain backing stores of abandoned canvases. Reuse one
      // thumbnail canvas and explicitly release its pixels on every path.
      canvas.width = 1; canvas.height = 1;
    }
  }

  /**
   * Appends the current page and its text and image resources to the PDF.
   * @return {Promise<void>} Page stored in the document.
   */
  async flush() {
    this.pdf.addPage();
  }

  /** Releases both reusable canvases, including on an aborted export. */
  release() {
    this.canvas.width = 1; this.canvas.height = 1;
    this.photoCanvas.width = 1; this.photoCanvas.height = 1;
  }

  /**
   * Finalizes the report, releasing the large canvas bitmap.
   * @return {Promise<Blob>} PDF download.
   */
  async finish() {
    await this.flush();
    this.release();
    return this.pdf.finish();
  }
}

/**
 * Builds a searchable PDF from the supplied inventory snapshot, keeping only
 * small JPEG thumbnails in the finished report.
 * @param {!Object} state Application snapshot and sample inclusion option.
 * @param {string} format One of summary or detail.
 * @param {(current: number, total: number)=>void=} progress Actual completed/processing row count.
 * @return {Promise<{file: Blob, name: string, timestamp: string}>} Completed export; errors abort the entire download.
 */
export async function buildInsuranceExport(state, format, progress = () => {}) {
  if (!['summary', 'detail'].includes(format)) throw Error(t('insurance.exportFailed'));
  const {rows, counts, complete, closed, open, totals} = insuranceInventory(state.collection, state.warehouse, state.insuranceIncludeSamples);
  const timestamp = new Date().toISOString();
  const report = new Report(timestamp);
  try {
    await report.next();
    await report.line(t('insurance.scope'));
    await report.line(t(state.insuranceIncludeSamples ? 'insurance.samplesIncluded' : 'insurance.samplesExcluded'));
    await report.line(t('insurance.evidenceNote'));
    await report.line(`${t('insurance.stock')}: ${rows.length} | ${t('home.status.closed')}: ${closed} | ${t('analytics.inventory.openedStatus')}: ${open}`, true);
    await report.line(`${t('insurance.value')}: ${totals.map(([currency, value]) => amount(value, currency)).join(' / ') || '–'}`);
    await report.line(`${t('insurance.complete')}: ${complete} / ${rows.length}`);
    for (const {key, count} of counts) await report.line(`${t(evidenceKeys[key])}: ${count} / ${rows.length}`);
    const rooms = new Map();
    for (const row of rows) {
      const room = row.place?.room || t('insurance.unassigned');
      rooms.set(room, (rooms.get(room) || 0) + 1);
    }
    await report.line(t('insurance.rooms'), true);
    for (const [room, count] of rooms) await report.line(`${room}: ${count}`);
    if (format !== 'summary') {
      for (const [index, row] of rows.entries()) {
        progress(index + 1, rows.length);
        if (index % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        await report.next();
        const bottle = row.bottle;
        await report.line(`#${bottle.inventoryNumber || '–'} | ${row.name}`, true);
        await report.line(`${t('forms.bottle.status')}: ${t(bottle.status === 'open' ? 'analytics.inventory.openedStatus' : 'home.status.closed')} | ${bottle.volumeType === 'sample' ? t('analytics.inventory.samples') : t('home.inventory.standardBottles')}`);
        await report.line(`${t('insurance.price')}: ${row.checks.price ? amount(bottle.purchasePrice, bottle.currency) : '–'}`);
        await report.line(`${t('insurance.date')}: ${row.checks.date ? bottle.purchaseDate : '–'}`);
        await report.line(`${t('insurance.volume')}: ${row.volumeMl == null ? '–' : `${row.volumeMl} ml`} | ${t('insurance.abv')}: ${row.abv == null ? '–' : `${row.abv} %`}`);
        await report.line(`${t('forms.bottle.seller')}: ${bottle.merchant || '–'}`);
        await report.line(`${t('insurance.location')}: ${row.place?.label || '–'}`);
        await report.line(`${t('insurance.outstanding')}: ${Object.keys(evidenceKeys).filter(key => !row.checks[key]).map(key => t(evidenceKeys[key])).join(', ') || '–'}`);
        if (row.photos.length) {
          try {
            const response = await resource(photoUrl(row.photos[0].path));
            await report.photo(await response.blob());
          } catch (error) {
            throw Error(t('insurance.photoExportFailed', {bottle: bottle.inventoryNumber || row.name}), {cause: error});
          }
        }
        await report.line(`${t('insurance.photo')}: ${row.photos.length}`);
        for (const file of row.files) await report.line(`${file.purchaseEvidence ? t('insurance.receipt') : t('insurance.otherAttachment')}: ${file.name}`);
      }
    }
    const pdf = await report.finish();
    return {file: pdf, name: `WCM-insurance-${timestamp.slice(0, 10)}-${format}.pdf`, timestamp};
  } finally {report.release();}
}

/**
 * Reads fresh inventory and warehouse revisions rather than exporting stale
 * in-memory data after another device changes the collection.
 * @param {boolean} includeSamples Requested inventory scope.
 * @return {Promise<{collection: Object, warehouse: Object, insuranceIncludeSamples: boolean, collectionETag: string, warehouseETag: string}>} Server snapshot and validators.
 */
export async function insuranceSnapshot(includeSamples) {
  const [collection, warehouse] = await Promise.all([resource('/api/collection'), resource('/api/warehouse')]);
  return {
    collection: await collection.json(), warehouse: await warehouse.json(),
    insuranceIncludeSamples: includeSamples,
    collectionETag: collection.headers.get('ETag'), warehouseETag: warehouse.headers.get('X-WCM-Store-ETag'),
  };
}

/**
 * Uploads only the compact PDF. The server validates the snapshot and returns
 * a one-use native download URL; no original files or ZIP Blob are retained.
 * @param {Awaited<ReturnType<typeof insuranceSnapshot>>} snapshot Exact inventory and warehouse revisions.
 * @param {Awaited<ReturnType<typeof buildInsuranceExport>>} report Detailed PDF.
 * @return {Promise<{url: string, name: string}>} Native ZIP download descriptor.
 */
export async function prepareInsuranceZip(snapshot, report) {
  const response = await resource(`/api/insurance/export/${snapshot.insuranceIncludeSamples ? 'all' : 'standard'}`, {
    method: 'POST', body: report.file,
    headers: {
      'Content-Type': 'application/pdf',
      'X-WCM-Collection-ETag': snapshot.collectionETag || '',
      'X-WCM-Warehouse-ETag': snapshot.warehouseETag || '',
      'X-WCM-Insurance-Timestamp': report.timestamp,
    },
  });
  const {id, name} = await response.json();
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof name !== 'string') throw Error(t('insurance.exportFailed'));
  return {url: `/api/insurance/export/${id}`, name};
}
