import {readAnalyticsDate} from './analytics-date.js';
import {isReferencePhoto} from './photo-images.js';

export const evidenceKeys = {
  number: 'insurance.number', price: 'insurance.price', date: 'insurance.date',
  photo: 'insurance.photo', receipt: 'insurance.receipt', location: 'insurance.location',
};

/**
 * Determines whether a physical bottle belongs to the selected insurance scope.
 * @param {import('./types.js').Bottle} bottle Physical inventory record.
 * @param {boolean} includeSamples Whether samples are included.
 * @return {boolean} True for eligible nonempty stock.
 */
function eligible(bottle, includeSamples) {
  return ['closed', 'open'].includes(bottle.status) && (includeSamples || bottle.volumeType !== 'sample');
}

/**
 * Counts eligible stock for both insurance scopes without loading media or storage.
 * @param {import('./types.js').Collection|null} collection Current collection.
 * @return {{standard: number, all: number}} Available counts for the scope switch.
 */
export function countInsuranceStock(collection) {
  let standard = 0, all = 0;
  for (const bottling of collection?.bottlings || []) for (const bottle of bottling.bottles || []) {
    if (eligible(bottle, true)) all++;
    if (eligible(bottle, false)) standard++;
  }
  return {standard, all};
}

/**
 * Projects the current physical inventory into a documentation checklist.
 * Missing prices are not zero; external catalogue images and unclassified files
 * are not ownership evidence. Empty bottles never enter the report.
 * @param {import('./types.js').Collection|null} collection Current collection.
 * @param {Object|null} warehouse Current warehouse data.
 * @param {boolean=} includeSamples Include nonempty physical samples.
 * @return {Object} Report rows, checklist counts and separate currency totals.
 */
export function insuranceInventory(collection, warehouse, includeSamples = false) {
  const locations = new Map();
  for (const room of warehouse?.rooms || []) {
    for (const furniture of room.furniture || []) {
      for (const shelf of furniture.shelves || []) {
        locations.set(shelf.id, {room: room.name, label: `${room.name} / ${furniture.name} / ${shelf.name}`});
      }
    }
  }
  const rows = (collection?.bottlings || []).flatMap(bottling => bottling.bottles.filter(bottle =>
    eligible(bottle, includeSamples)).map(bottle => {
      const photos = (bottle.photos || []).filter(photo => photo.path && !isReferencePhoto(photo));
      const files = bottle.files || [];
      const place = locations.get(warehouse?.assignments?.[bottle.id]) || null;
      const checks = {
        number: Boolean(bottle.inventoryNumber?.trim()),
        price: typeof bottle.purchasePrice === 'number' && Number.isFinite(bottle.purchasePrice) && bottle.purchasePrice >= 0 && /^[A-Z]{3}$/.test(bottle.currency || ''),
        date: Boolean(readAnalyticsDate(bottle.purchaseDate)),
        photo: photos.length > 0,
        receipt: files.some(file => file.purchaseEvidence === true),
        location: Boolean(place),
      };
      return {bottlingId: bottling.id, name: bottling.fullName ?? bottling.name, abv: bottling.abv, label: bottling.label, bottledFor: bottling.bottledFor, market: bottling.market, coreRange: bottling.coreRange, volumeMl: bottle.volumeMl ?? bottling.volumeMl, bottle, photos, files, place, checks, complete: Object.values(checks).every(Boolean)};
    }));
  rows.sort((a, b) => String(a.bottle.inventoryNumber || '').localeCompare(String(b.bottle.inventoryNumber || ''), undefined, {numeric: true}) || a.name.localeCompare(b.name));
  const totals = new Map();
  for (const row of rows) {
    if (row.checks.price) {
      const currency = row.bottle.currency;
      totals.set(currency, (totals.get(currency) || 0) + row.bottle.purchasePrice);
    }
  }
  const keys = ['number', 'price', 'date', 'photo', 'receipt', 'location'];
  return {
    rows, counts: keys.map(key => ({key, count: rows.filter(row => row.checks[key]).length})),
    complete: rows.filter(row => row.complete).length,
    closed: rows.filter(row => row.bottle.status === 'closed').length,
    open: rows.filter(row => row.bottle.status === 'open').length,
    totals: [...totals].sort(([a], [b]) => a.localeCompare(b)),
  };
}

/**
 * Bounds a path component by UTF-8 bytes without splitting Unicode characters.
 * @param {string} text Sanitized name.
 * @param {number} limit Maximum encoded bytes.
 * @return {string} Truncated name without trailing Windows-invalid characters.
 */
function boundedName(text, limit) {
  const encoder = new TextEncoder();
  let result = '', length = 0;
  for (const character of text) {
    length += encoder.encode(character).length;
    if (length > limit) break;
    result += character;
  }
  return result.replace(/[. ]+$/u, '');
}

/**
 * Converts user-provided names into portable, single ZIP path components.
 * @param {string} text Recorded display name.
 * @param {string} fallback Nonempty fallback for unusable names.
 * @return {string} Safe component, including Windows device-name protection.
 */
function portableName(text, fallback) {
  const cleaned = String(text || '').normalize('NFC').replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').trim().replace(/^[. ]+|[. ]+$/gu, '') || fallback;
  return /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3]|conin\$|conout\$)(?:\s*\.|$)/iu.test(cleaned) ? `_${cleaned}` : cleaned;
}

/**
 * Allocates a portable name unique on case-insensitive filesystems, preserving extensions.
 * @param {Set<string>} used Already allocated normalized names in this directory.
 * @param {string} stem Sanitized base name.
 * @param {string} extension Safe extension including its leading dot, or empty.
 * @param {number} limit Maximum UTF-8 bytes for the component.
 * @return {string} Unique name with a collision suffix if needed.
 */
function uniqueName(used, stem, extension, limit) {
  const encoder = new TextEncoder();
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? '' : ` (${index})`;
    const base = portableName(boundedName(stem, limit - encoder.encode(suffix + extension).length - 1), 'Item');
    const name = `${base}${suffix}${extension}`;
    const key = name.normalize('NFKC').toUpperCase();
    if (used.has(key)) continue;
    used.add(key);
    return name;
  }
}

/**
 * Plans human-readable evidence paths identically in browser and server. Allocation
 * uses stable bottle IDs only as a private tie-breaker, independent of locale sorting.
 * @param {{name: string, bottle: {id: string, inventoryNumber?: string}, photos: {path: string}[], files: {name: string}[]}[]} rows Current physical inventory rows.
 * @param {(key: string) => string} t Export catalog lookup shared by browser and server.
 * @return {{reportName: string, paths: Map<string, {directory: string, photos: string[], documents: string[]}>}} Archive paths keyed by internal bottle ID.
 */
export function insuranceEvidencePaths(rows, t) {
  const reportName = portableName(t('exports.insurance.reportName'), 'Insurance-documentation.pdf');
  const photoDirectory = portableName(t('detail.actions.addPhotosShort'), 'Photos');
  const documentDirectory = portableName(t('exports.insurance.documents'), 'Documents');
  const used = new Set([reportName.toUpperCase(), 'MANIFEST.JSON']);
  /** @type {Map<string, {directory: string, photos: string[], documents: string[]}>} */
  const paths = new Map();
  const ordered = [...rows].sort((a, b) => a.bottle.id < b.bottle.id ? -1 : a.bottle.id > b.bottle.id ? 1 : 0);
  for (const row of ordered) {
    if (!row.photos.length && !row.files.length) continue;
    const number = row.bottle.inventoryNumber?.trim();
    const stem = portableName(`${number ? `${number} - ` : ''}${row.name}`, t('forms.bottling.title'));
    const directory = uniqueName(used, stem, '', 88);
    const photos = row.photos.map((photo, index) => {
      const extension = photo.path.match(/\.(?:jpg|jpeg|png|webp|gif)$/i)?.[0] || '';
      return `${directory}/${photoDirectory}/${directory} - ${String(index + 1).padStart(2, '0')}${extension}`;
    });
    const documentNames = new Set();
    const documents = row.files.map(file => {
      const name = portableName(file.name, t('exports.insurance.document'));
      const dot = name.lastIndexOf('.');
      const extension = dot > 0 ? boundedName(name.slice(dot), 24) : '';
      const base = extension ? name.slice(0, dot) : name;
      return `${directory}/${documentDirectory}/${uniqueName(documentNames, base, extension, 100)}`;
    });
    paths.set(row.bottle.id, {directory, photos, documents});
  }
  return {reportName, paths};
}
