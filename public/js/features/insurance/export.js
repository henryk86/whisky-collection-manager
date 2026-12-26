import {insuranceInventory, insuranceEvidencePaths} from '../../domain/insurance.js';
import {currentLanguage, t, formatNumber} from '../../i18n/index.js';
import {httpResponseError} from '../../api.js';
import {TextPdf, wrapReportText, renderGlyph} from './pdf.js';
import {formatDate, formatDateTime, formatMoney} from '../../ui/format.js';
import {resourceUrl} from '../../ui/resource-url.js';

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
  return formatMoney(value, currency);
}

/**
 * Encodes a white-background photo thumbnail as JPEG.
 * @param {HTMLCanvasElement} canvas Rendered photograph.
 * @return {Promise<Blob>} JPEG thumbnail.
 */
function photoImage(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('insurance.exportFailed'))), 'image/jpeg', 0.92));
}

// Print equivalents of the light :root tokens in public/styles/tokens.css.
// Never resolve these through the active document theme (which may be dark).
const PRINT = Object.freeze({navy: '#102c4b', gold: '#bd9862', kicker: '#855f30', ink: '#1e3245', muted: '#5f6872', line: '#e4e1da', table: '#eeeae0'});
const LEFT = 84;
const RIGHT = 1156;
const CONTENT_WIDTH = RIGHT - LEFT;
const BOTTOM = 1630;
const GAP = 32;
const TOP = 192;
const COMPACT_TOP = 110;
const INDEX_NUMBER_X = LEFT + 16;
const INDEX_NAME_X = LEFT + 296;
const INDEX_PAGE_X = RIGHT - 16;
const INDEX_SIZE = 27;
const INDEX_LINE = 36;
const INDEX_PADDING = 20;
const INDEX_TOP = COMPACT_TOP + 84 + 52;

/** @typedef {{row: number, numbers: string[], names: string[], height: number}} IndexEntry */

/** Lays out searchable, print-friendly A4 pages in the WCM visual language. */
class Report {
  /**
   * Initializes a paginated A4 report with a fixed snapshot time.
   * @param {string} timestamp Snapshot creation time in ISO format.
   * @param {AbortSignal=} signal Cancellation of report creation.
   */
  constructor(timestamp, signal) {
    this.timestamp = timestamp;
    this.signal = signal;
    this.pdf = new TextPdf();
    this.canvas = document.createElement('canvas');
    this.photoCanvas = document.createElement('canvas');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw Error(t('insurance.exportFailed'));
    this.ctx = ctx;
    this.page = 0;
    this.pageOpen = false;
    this.y = 0;
    this.logo = 0;
    this.reference = '';
  }

  /**
   * Rasterizes the actual WCM SVG once and reuses its PDF image resource.
   * @return {Promise<void>} Logo ready for the first page, without extra dependencies.
   */
  async loadLogo() {
    const image = new Image();
    const url = URL.createObjectURL(await (await resource(resourceUrl('/assets/logo.svg'), {signal: this.signal})).blob());
    const canvas = this.photoCanvas;
    try {
      image.src = url;
      await image.decode();
      canvas.width = 320; canvas.height = 320;
      const ctx = canvas.getContext('2d', {alpha: false});
      if (!ctx) throw Error(t('insurance.exportFailed'));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      this.logo = this.pdf.registerImage(await photoImage(canvas), canvas.width, canvas.height);
    } finally {
      URL.revokeObjectURL(url);
      canvas.width = 1; canvas.height = 1;
    }
  }

  /**
   * Flushes the prior page and starts a page with a full or compact brand header and footer.
   * @return {Promise<void>} New page ready to receive content.
   */
  async next() {
    this.flush();
    this.page++;
    this.pageOpen = true;
    const first = this.page === 1;
    if (first) {
      this.pdf.placeImage(this.logo, LEFT, 36, 112, 112);
      this.text(t('ui.branding.privateReserve'), LEFT + 132, 72, 17, true, PRINT.kicker);
    }
    const words = [t('ui.branding.whiskyLabel'), t('ui.branding.collectionLabel'), t('ui.branding.managerLabel')];
    const size = first ? 29 : 23;
    let wordX = first ? LEFT + 132 : LEFT;
    for (const [index, word] of words.entries()) {
      this.text(word, wordX, first ? 108 : 58, size, false, index === 1 ? PRINT.kicker : PRINT.navy, true, index === 1);
      wordX += this.measure(`${word} `, size, false, true, index === 1);
    }
    this.pdf.rect(LEFT, first ? 150 : 78, CONTENT_WIDTH, first ? 3 : 2, PRINT.gold);
    this.pdf.rect(LEFT, 1658, CONTENT_WIDTH, 2, PRINT.gold);
    const date = formatDateTime(this.timestamp, 'UTC', false);
    this.text(`${t('insurance.snapshot')}: ${date}`, LEFT, 1696, 20, false, PRINT.muted);
    const pageLabel = t('insurance.pdfPage', {page: this.page});
    this.text(pageLabel, RIGHT - this.measure(pageLabel, 20), 1696, 20, false, PRINT.muted);
    this.y = first ? TOP : COMPACT_TOP;
    if (this.reference) {
      // A short identifier on every continuation keeps detached pages attributable.
      await this.paragraph(this.reference, LEFT, CONTENT_WIDTH, 20, true, PRINT.kicker);
      this.y += 8;
    }
  }

  /** Publishes the current page, if any, without starting another one. */
  flush() {
    if (!this.pageOpen) return;
    this.pdf.addPage();
    this.pageOpen = false;
  }

  /**
   * Plans the complete index once, including unusually long names or inventory numbers.
   * Page numbers use a separate fixed-width column and cannot change this layout.
   * @param {{name: string, bottle: {inventoryNumber?: string}, checks: {number: boolean}}[]} rows Exported physical bottles in report order.
   * @return {IndexEntry[][]} Index pages with wrapped, paginated entries.
   */
  planIndex(rows) {
    /** @type {IndexEntry[][]} */
    const pages = [[]];
    let y = INDEX_TOP;
    const capacity = Math.floor((BOTTOM - INDEX_TOP - INDEX_PADDING) / INDEX_LINE);
    for (const [row, entry] of rows.entries()) {
      const numbers = entry.checks.number ? this.lines(String(entry.bottle.inventoryNumber), INDEX_NAME_X - INDEX_NUMBER_X - 16, INDEX_SIZE) : [];
      const names = this.lines(entry.name, INDEX_PAGE_X - INDEX_NAME_X - 100, INDEX_SIZE);
      const length = Math.max(numbers.length, names.length);
      for (let offset = 0; offset < length; offset += capacity) {
        const lines = Math.min(capacity, length - offset);
        const height = lines * INDEX_LINE + INDEX_PADDING;
        if (y + height > BOTTOM) {
          pages.push([]);
          y = INDEX_TOP;
        }
        pages[pages.length - 1].push({row, numbers: numbers.slice(offset, offset + lines), names: names.slice(offset, offset + lines), height});
        y += height;
      }
    }
    return pages;
  }

  /**
   * Renders the planned index with actual detail start pages, not estimated offsets.
   * @param {IndexEntry[][]} pages Precomputed index page layout.
   * @param {number[]} detailPages First physical PDF page of each bottle's detail.
   * @return {Promise<void>} Index appended, ready to be inserted in the PDF page tree.
   */
  async renderIndex(pages, detailPages) {
    for (const entries of pages) {
      await new Promise(resolve => setTimeout(resolve, 0));
      this.signal?.throwIfAborted();
      await this.next();
      this.text(t('insurance.pdfIndex'), LEFT, COMPACT_TOP + 54, 54, false, PRINT.navy, true);
      const headerY = COMPACT_TOP + 84;
      this.pdf.rect(LEFT, headerY, CONTENT_WIDTH, 48, PRINT.table);
      this.text(t('insurance.number'), INDEX_NUMBER_X, headerY + 32, 23, true, PRINT.navy);
      this.text(t('analytics.table.bottling'), INDEX_NAME_X, headerY + 32, 23, true, PRINT.navy);
      const label = t('insurance.pdfIndexPage');
      this.text(label, INDEX_PAGE_X - this.measure(label, 23, true), headerY + 32, 23, true, PRINT.navy);
      this.y = INDEX_TOP;
      for (const entry of entries) {
        const baseline = this.y + INDEX_SIZE + 8;
        for (const [line, value] of entry.numbers.entries()) this.text(value, INDEX_NUMBER_X, baseline + line * INDEX_LINE, INDEX_SIZE);
        for (const [line, value] of entry.names.entries()) this.text(value, INDEX_NAME_X, baseline + line * INDEX_LINE, INDEX_SIZE);
        const page = String(detailPages[entry.row]);
        this.text(page, INDEX_PAGE_X - this.measure(page, INDEX_SIZE, true), baseline, INDEX_SIZE, true, PRINT.navy);
        this.y += entry.height;
        this.pdf.rect(LEFT, this.y - 2, CONTENT_WIDTH, 1.5, PRINT.line);
      }
    }
    this.flush();
  }

  /**
   * Lists priced closed bottles in the selected export scope, with separate currency totals.
   * @param {Object[]} rows Physical inventory rows with validated price checks.
   * @return {Promise<void>} Completed purchase price pages.
   */
  async purchasePrices(rows) {
    const totals = new Map();
    const entries = [];
    for (const row of rows) {
      const bottle = row.bottle;
      if (bottle.status !== 'closed' || !row.checks.price) continue;
      entries.push([bottle.inventoryNumber || '—', row.name, amount(bottle.purchasePrice, bottle.currency)]);
      totals.set(bottle.currency, (totals.get(bottle.currency) || 0) + bottle.purchasePrice);
    }
    for (const [currency, value] of [...totals].sort(([a], [b]) => a.localeCompare(b))) {
      entries.push(['', t('insurance.pdfPurchaseTotal'), amount(value, currency)]);
    }
    await this.next();
    this.purchaseHeader();
    if (!entries.length) await this.paragraph(t('insurance.pdfPurchaseEmpty'));
    for (const [index, entry] of entries.entries()) {
      if (index % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      this.signal?.throwIfAborted();
      const bold = index >= entries.length - totals.size;
      const columns = [this.lines(entry[0], 264, INDEX_SIZE, bold), this.lines(entry[1], 460, INDEX_SIZE, bold), this.lines(entry[2], 300, INDEX_SIZE, bold)];
      const length = Math.max(...columns.map(lines => lines.length));
      for (let line = 0; line < length; line++) {
        if (this.y + INDEX_LINE + INDEX_PADDING > BOTTOM) {await this.next(); this.purchaseHeader();}
        const baseline = this.y + INDEX_SIZE + 8;
        this.text(columns[0][line] || '', INDEX_NUMBER_X, baseline, INDEX_SIZE, bold);
        this.text(columns[1][line] || '', INDEX_NAME_X, baseline, INDEX_SIZE, bold);
        const price = columns[2][line] || '';
        this.text(price, INDEX_PAGE_X - this.measure(price, INDEX_SIZE, bold), baseline, INDEX_SIZE, bold);
        this.y += INDEX_LINE;
      }
      this.y += INDEX_PADDING;
      this.pdf.rect(LEFT, this.y - 2, CONTENT_WIDTH, 1.5, bold ? PRINT.gold : PRINT.line);
    }
    this.flush();
  }

  /** Draws the purchase table heading and repeated column labels. */
  purchaseHeader() {
    this.text(t('insurance.pdfPurchaseTitle'), LEFT, COMPACT_TOP + 54, 44, false, PRINT.navy, true);
    const headerY = COMPACT_TOP + 84;
    this.pdf.rect(LEFT, headerY, CONTENT_WIDTH, 48, PRINT.table);
    this.text(t('insurance.number'), INDEX_NUMBER_X, headerY + 32, 23, true, PRINT.navy);
    this.text(t('analytics.table.bottling'), INDEX_NAME_X, headerY + 32, 23, true, PRINT.navy);
    const label = t('insurance.pdfPurchasePrice');
    this.text(label, INDEX_PAGE_X - this.measure(label, 23, true), headerY + 32, 23, true, PRINT.navy);
    this.y = INDEX_TOP;
  }

  /**
   * Measures text in the PDF's corresponding Base-14 font family.
   * @param {string} text Plain text.
   * @param {number} size Logical pixel size.
   * @param {boolean=} bold Font weight.
   * @param {boolean=} serif Use Times-compatible metrics.
   * @param {boolean=} italic Use the italic serif brand face.
   * @return {number} Text width in logical pixels.
   */
  measure(text, size, bold = false, serif = false, italic = false) {
    this.ctx.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${serif ? 'Times New Roman, serif' : 'Arial, sans-serif'}`;
    return this.ctx.measureText(text).width;
  }

  /**
   * Adds native, selectable PDF text at the given baseline.
   * @param {string} text Plain text.
   * @param {number} x Horizontal position.
   * @param {number} y Top-origin baseline.
   * @param {number} size Logical pixel size.
   * @param {boolean=} bold Font weight.
   * @param {string=} color Trusted print palette color.
   * @param {boolean=} serif Use the serif heading face.
   * @param {boolean=} italic Use the italic serif brand face.
   */
  text(text, x, y, size, bold = false, color = PRINT.ink, serif = false, italic = false) {
    this.pdf.text(text, x, y, size, bold, value => this.measure(value, size, bold, serif, italic), (character, weight) => renderGlyph(character, weight, serif, italic, t('insurance.exportFailed')), serif, color, italic);
  }

  /**
   * Wraps report text using the same measurement as native text output.
   * @param {string} text Plain text.
   * @param {number} width Available width in logical pixels.
   * @param {number} size Logical font size.
   * @param {boolean=} bold Font weight.
   * @param {boolean=} serif Serif face.
   * @return {string[]} Wrapped lines.
   */
  lines(text, width, size, bold = false, serif = false) {
    return wrapReportText(text, width - 8, value => this.measure(value, size, bold, serif));
  }

  /**
   * Reserves space for a block, keeping headings with their first content line.
   * @param {number} height Required height in logical pixels.
   * @return {Promise<void>} Space available on the current or next page.
   */
  async ensure(height) {
    if (this.y + height > BOTTOM) await this.next();
  }

  /**
   * Appends wrapped text, preserving even long unbroken names across pages.
   * @param {string} text Plain text.
   * @param {number=} x Left edge.
   * @param {number=} width Available width.
   * @param {number=} size Logical font size.
   * @param {boolean=} bold Font weight.
   * @param {string=} color Print palette color.
   * @param {boolean=} serif Serif face.
   * @return {Promise<void>} Paragraph placed on one or more pages.
   */
  async paragraph(text, x = LEFT, width = CONTENT_WIDTH, size = 27, bold = false, color = PRINT.ink, serif = false) {
    const height = Math.ceil(size * 1.4);
    for (const line of this.lines(text, width, size, bold, serif)) {
      await this.ensure(height);
      this.text(line, x, this.y + size, size, bold, color, serif);
      this.y += height;
    }
  }

  /**
   * Adds a section heading, with room for its first entry.
   * @param {string} title Localized section title.
   * @return {Promise<void>} Heading placed.
   */
  async section(title) {
    await this.ensure(190);
    this.pdf.rect(LEFT, this.y, CONTENT_WIDTH, 2, PRINT.line);
    this.y += 20;
    await this.paragraph(title, LEFT, CONTENT_WIDTH, 36, false, PRINT.navy, true);
    this.y += 16;
  }

  /**
   * Draws pairs of metric cards with dynamic heights and square corners.
   * @param {{label: string, values: string[]}[]} metrics Existing inventory quantities and acquisition totals.
   * @return {Promise<void>} Cards placed, with currency totals on separate lines.
   */
  async metrics(metrics) {
    for (let i = 0; i < metrics.length; i += 2) {
      const width = i === metrics.length - 1 ? CONTENT_WIDTH : (CONTENT_WIDTH - GAP) / 2;
      const cards = metrics.slice(i, i + 2).map(metric => ({
        labels: this.lines(metric.label.toLocaleUpperCase(currentLanguage()), width - 48, 21, true),
        values: metric.values.flatMap(value => this.lines(value, width - 48, 58, false, true)),
      }));
      const height = Math.max(...cards.map(card => 48 + card.labels.length * 30 + card.values.length * 70));
      await this.ensure(height);
      for (const [index, card] of cards.entries()) {
        const x = LEFT + index * (width + GAP);
        this.pdf.rect(x, this.y, width, height, '', PRINT.line);
        this.pdf.rect(x, this.y, width, 5, PRINT.gold);
        let y = this.y + 24;
        for (const label of card.labels) {this.text(label, x + 24, y + 21, 21, true, PRINT.muted); y += 30;}
        for (const value of card.values) {this.text(value, x + 24, y + 58, 58, false, PRINT.navy, true); y += 70;}
      }
      this.y += height + 24;
    }
  }

  /**
   * Renders the room table with repeating headers and wrapped room names.
   * @param {Map<string, number>} rooms Room names and actual stock counts.
   * @param {number} total Total bottles in scope.
   * @return {Promise<void>} Complete table placed across pages.
   */
  async rooms(rooms, total) {
    await this.ensure(200);
    await this.section(t('insurance.rooms'));
    this.roomHeader();
    /** @type {[string, number][]} */
    const entries = [...rooms, [t('insurance.pdfTotal'), total]];
    for (const [roomIndex, [room, count]] of entries.entries()) {
      if (roomIndex % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      this.signal?.throwIfAborted();
      const isTotal = roomIndex === entries.length - 1;
      const lines = this.lines(String(room), CONTENT_WIDTH - 280, 27, isTotal);
      for (const [index, line] of lines.entries()) {
        if (this.y + 48 > BOTTOM) {await this.next(); this.roomHeader();}
        this.text(line, LEFT + 16, this.y + 32, 27, isTotal);
        if (index === 0) {
          const value = String(count);
          this.text(value, RIGHT - 16 - this.measure(value, 27, isTotal), this.y + 32, 27, isTotal);
        }
        this.y += 42;
      }
      this.pdf.rect(LEFT, this.y, CONTENT_WIDTH, 1.5, isTotal ? PRINT.gold : PRINT.line);
      this.y += 6;
    }
    this.y += 24;
  }

  /** Draws the light table header at the current cursor. */
  roomHeader() {
    this.pdf.rect(LEFT, this.y, CONTENT_WIDTH, 48, PRINT.table);
    this.text(t('insurance.pdfRoom'), LEFT + 16, this.y + 32, 23, true, PRINT.navy);
    const label = t('insurance.pdfBottles');
    this.text(label, RIGHT - 16 - this.measure(label, 23, true), this.y + 32, 23, true, PRINT.navy);
    this.y += 52;
  }

  /**
   * Writes an available field, omitting absent data rather than inventing placeholders.
   * @param {string} label Localized field name.
   * @param {string} value Recorded field value.
   * @param {number} x Left edge of the data column.
   * @param {number} width Available column width.
   * @param {boolean=} prominent Emphasize a recorded purchase price.
   * @return {Promise<void>} Field placed.
   */
  async field(label, value, x, width, prominent = false) {
    const size = prominent ? 54 : 29;
    const page = this.page;
    await this.ensure(36 + Math.ceil(size * 1.4));
    if (this.page !== page) {x = LEFT; width = CONTENT_WIDTH;}
    await this.paragraph(label, x, width, 22, false, PRINT.muted);
    await this.paragraph(value, x, width, size, false, prominent ? PRINT.navy : PRINT.ink, prominent);
    this.y += 18;
  }

  /**
   * Adds one original-photo preview without cropping or modifying the source.
   * @param {Blob} blob Original image bytes.
   * @param {number} top Top of the photo column.
   * @return {Promise<number>} Bottom of the photo in logical pixels.
   */
  async photo(blob, top) {
    const bitmap = await createImageBitmap(blob);
    const canvas = this.photoCanvas;
    try {
      const scale = Math.min(540 / bitmap.width, 550 / bitmap.height);
      const displayScale = Math.min(460 / bitmap.width, 620 / bitmap.height);
      const w = bitmap.width * displayScale, h = bitmap.height * displayScale;
      try {
        canvas.width = Math.max(1, Math.ceil(bitmap.width * scale));
        canvas.height = Math.max(1, Math.ceil(bitmap.height * scale));
        const ctx = canvas.getContext('2d', {alpha: false});
        if (!ctx) throw Error(t('insurance.exportFailed'));
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {bitmap.close();}
      this.pdf.rect(LEFT, top, 480, h + 20, '', PRINT.line);
      this.pdf.image(await photoImage(canvas), canvas.width, canvas.height, LEFT + (480 - w) / 2, top + 10, w, h);
      return top + h + 20;
    } finally {
      // Safari can retain backing stores of abandoned canvases.
      canvas.width = 1; canvas.height = 1;
    }
  }

  /** Releases both reusable canvases, including on an aborted export. */
  release() {
    this.canvas.width = 1; this.canvas.height = 1;
    this.photoCanvas.width = 1; this.photoCanvas.height = 1;
  }

  /**
   * Finalizes the report and releases its canvas bitmaps.
   * @return {Blob} Searchable PDF download.
   */
  finish() {
    this.flush();
    this.release();
    return this.pdf.finish();
  }
}

/**
 * Builds a searchable PDF from the supplied inventory snapshot, keeping only
 * small JPEG thumbnails in the finished report.
 * @param {!Object} state Application snapshot and sample inclusion option.
 * @param {string} format One of summary, detail or zip.
 * @param {(current: number, total: number)=>void=} progress Actual completed/processing row count.
 * @param {AbortSignal=} signal Cancellation of report creation.
 * @return {Promise<{file: Blob, name: string, timestamp: string, language: string}>} Completed export; errors abort the entire download.
 */
export async function buildInsuranceExport(state, format, progress = () => {}, signal) {
  signal?.throwIfAborted();
  if (!['summary', 'detail', 'zip'].includes(format)) throw Error(t('insurance.exportFailed'));
  const {rows, closed, open, totals} = insuranceInventory(state.collection, state.warehouse, state.insuranceIncludeSamples, state.insuranceIncludeOpen !== false);
  const timestamp = new Date().toISOString();
  const language = currentLanguage();
  const archivePaths = format === 'zip' ? insuranceEvidencePaths(rows, t).paths : new Map();
  const report = new Report(timestamp, signal);
  try {
    await report.loadLogo();
    await report.next();
    await report.paragraph(t('insurance.pdfInventory'), LEFT, CONTENT_WIDTH, 54, false, PRINT.navy, true);
    await report.paragraph(t('insurance.title'), LEFT, CONTENT_WIDTH, 28, false, PRINT.muted);
    report.y += 30;
    const metrics = [{label: t('insurance.stock'), values: [String(rows.length)]}];
    // Keep distinct currencies together without allowing a card to exceed a page.
    const values = totals.map(([currency, value]) => amount(value, currency));
    for (let i = 0; i < values.length; i += 4) {
      metrics.push({label: t('insurance.value'), values: values.slice(i, i + 4)});
    }
    metrics.push({label: t('home.status.closed'), values: [String(closed)]}, {label: t('analytics.inventory.openedStatus'), values: [String(open)]});
    await report.metrics(metrics);
    const rooms = new Map();
    for (const row of rows) {
      const room = row.place?.room || t('insurance.unassigned');
      rooms.set(room, (rooms.get(room) || 0) + 1);
    }
    await report.rooms(rooms, rows.length);
    await report.paragraph(t('insurance.pdfScope'), LEFT, CONTENT_WIDTH, 23, false, PRINT.muted);
    if (totals.length) await report.paragraph(t('insurance.pdfValueNote'), LEFT, CONTENT_WIDTH, 23, false, PRINT.muted);
    if (format !== 'summary' && rows.length) {
      const indexPages = report.planIndex(rows);
      const summaryPages = report.page;
      const detailPages = [];
      // Reserve the index's page numbers, then render the details only once.
      report.flush();
      report.page += indexPages.length;
      await report.purchasePrices(rows);
      for (const [index, row] of rows.entries()) {
        progress(index + 1, rows.length);
        if (index % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        const bottle = row.bottle;
        report.reference = '';
        await report.next();
        detailPages.push(report.page);
        if (row.checks.number) {
          const identifier = `${t('insurance.number')} ${bottle.inventoryNumber}`;
          await report.paragraph(identifier, LEFT, CONTENT_WIDTH, 23, true, PRINT.kicker);
          // Bound the repeated header so an exceptionally long identifier cannot recurse.
          if (report.measure(identifier, 20, true) < CONTENT_WIDTH - 8) report.reference = identifier;
        }
        await report.paragraph(row.name, LEFT, CONTENT_WIDTH, 50, false, PRINT.navy, true);
        await report.paragraph(`${bottle.volumeType === 'sample' ? t('imports.bottles.sample') : t('imports.bottles.standard')} · ${t(bottle.status === 'open' ? 'analytics.inventory.openedStatus' : 'home.status.closed')}`, LEFT, CONTENT_WIDTH, 26, false, PRINT.muted);
        report.y += 28;
        let photoBottom = report.y;
        let photoPage = 0;
        if (row.photos.length) {
          try {
            await report.ensure(640);
            photoPage = report.page;
            const response = await resource(photoUrl(row.photos[0].path), {signal});
            photoBottom = await report.photo(await response.blob(), report.y);
          } catch (error) {
            throw Error(t('insurance.photoExportFailed', {bottle: bottle.inventoryNumber || row.name}), {cause: error});
          }
        }
        const fields = [
          {label: t('forms.bottle.purchasePrice'), value: row.checks.price ? amount(bottle.purchasePrice, bottle.currency) : '', prominent: true},
          {label: t('insurance.volume'), value: row.volumeMl == null ? '' : `${formatNumber(row.volumeMl)} ml`},
          {label: t('insurance.abv'), value: row.abv == null ? '' : `${formatNumber(row.abv)} %`},
          {label: t('insurance.date'), value: row.checks.date ? formatDate(bottle.purchaseDate) : ''},
          {label: t('forms.bottle.seller'), value: bottle.merchant},
          {label: t('insurance.location'), value: row.place?.label},
          {label: t('forms.bottling.label'), value: row.label},
          {label: t('forms.bottling.bottledFor'), value: row.bottledFor},
          {label: t('forms.bottling.market'), value: row.market},
          {label: t('forms.bottle.bottleNumber'), value: bottle.bottleNumber},
          {label: t('bottling.properties.coreRange.label'), value: row.coreRange == null ? '' : t(`bottling.properties.coreRange.${row.coreRange}`)},
        ];
        for (const field of fields) {
          if (!String(field.value ?? '').trim()) continue;
          const x = report.page === photoPage ? LEFT + 480 + GAP : LEFT;
          await report.field(field.label, field.value, x, RIGHT - x, field.prominent);
        }
        if (report.page === photoPage) report.y = Math.max(report.y, photoBottom);
        const archive = archivePaths.get(bottle.id);
        if (archive) {
          report.y += 12;
          await report.field(t('insurance.pdfArchiveDirectory'), archive.directory, LEFT, CONTENT_WIDTH);
        }
        if (row.files.length) {
          report.y += 24;
          await report.section(t('insurance.pdfAttachments'));
          for (const file of row.files) {
            await report.field(file.purchaseEvidence ? t('insurance.receipt') : t('insurance.otherAttachment'), file.name, LEFT, CONTENT_WIDTH);
          }
        }
      }
      // The detail layout determines the real page references (including continuation pages).
      // Append the index using those numbers, then insert it after the summary in the page tree.
      report.flush();
      report.reference = '';
      report.page = summaryPages;
      await report.renderIndex(indexPages, detailPages);
      report.pdf.moveTrailingPages(summaryPages, indexPages.length);
    }
    signal?.throwIfAborted();
    const pdf = report.finish();
    return {file: pdf, name: `${t('exports.insurance.filename')}-${timestamp.slice(0, 10)}-${t(`exports.insurance.${format}`)}.pdf`, timestamp, language};
  } finally {report.release();}
}

/**
 * Reads fresh inventory and warehouse revisions rather than exporting stale
 * in-memory data after another device changes the collection.
 * @param {boolean} includeSamples Requested inventory scope.
 * @param {AbortSignal=} signal Cancellation of snapshot retrieval.
 * @param {boolean=} includeOpen Include opened bottles.
 * @return {Promise<{collection: Object, warehouse: Object, insuranceIncludeSamples: boolean, insuranceIncludeOpen: boolean, collectionETag: string, warehouseETag: string}>} Server snapshot and validators.
 */
export async function insuranceSnapshot(includeSamples, signal, includeOpen = true) {
  const [collection, warehouse] = await Promise.all([resource('/api/collection', {signal}), resource('/api/warehouse', {signal})]);
  return {
    collection: await collection.json(), warehouse: await warehouse.json(),
    insuranceIncludeSamples: includeSamples, insuranceIncludeOpen: includeOpen,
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
  const response = await resource(`/api/insurance/export/${`${snapshot.insuranceIncludeSamples ? 'all' : 'standard'}${snapshot.insuranceIncludeOpen === false ? '-closed' : ''}`}`, {
    method: 'POST', body: report.file,
    headers: {
      'Content-Type': 'application/pdf',
      'X-WCM-Collection-ETag': snapshot.collectionETag || '',
      'X-WCM-Warehouse-ETag': snapshot.warehouseETag || '',
      'X-WCM-Insurance-Timestamp': report.timestamp,
      'X-WCM-Insurance-Language': report.language,
    },
  });
  const {id, name} = await response.json();
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof name !== 'string') throw Error(t('insurance.exportFailed'));
  return {url: `/api/insurance/export/${id}`, name};
}

/**
 * Removes a staged insurance report before handing off the native download.
 * @param {string} url Prepared export URL.
 * @return {Promise<void>} Server cleanup completion.
 */
export async function cancelInsuranceZip(url) {
  await resource(url, {method: 'DELETE'});
}
