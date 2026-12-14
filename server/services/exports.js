import {bottlingDistilleryIds} from '../../shared/collection-selectors.js';
import {BOTTLE_STATUS} from '../../shared/bottle-status.js';
import {distillationPeriodText} from '../../shared/bottling-properties.js';
import {safeWhiskybaseUrl} from '../../shared/bottling-references.js';
import fs from 'node:fs';
import path from 'node:path';
import {read} from '../storage/collection-store.js';
import {ROOT, BACKUP_DIR} from '../storage/paths.js';
import {csv} from '../exports/csv.js';
import {xlsx} from '../exports/xlsx.js';
import crypto from 'node:crypto';
import {writeReadableZip, inspectReadableZip} from '../../shared/backup-zip.js';
import {readBackupPassword} from '../../shared/backup-password.js';
import {authorizeAdmin} from './backups.js';
import {fail} from '../domain/errors.js';
// The CSV/XLSX list format is deliberately German and remains byte-compatible.
const EXPORT_STATUS_LABELS = Object.freeze({
  [BOTTLE_STATUS.CLOSED]: 'Geschlossen',
  [BOTTLE_STATUS.OPEN]: 'Geöffnet',
  [BOTTLE_STATUS.EMPTY]: 'Leer',
});
/**
 * Projects the collection into a common list used by CSV and Excel.
 *
 * @return {Array<Array<string|number|boolean|null|undefined>>} Header and one row per physical bottle.
 */
function collectionRows() {
  const db = read();
  const ds = new Map(db.distilleries.map(d => [d.id, d.name]));
  /** @type {Array<Array<string|number|boolean|null|undefined>>} */
  const rows = [[
    'Inventarnummer',
    'Status',
    'Destillerien',
    'Whisky-Kategorie',
    'Marke',
    'Abfüller',
    'Zusammensetzung vollständig',
    'Whiskyname',
    'Zusatzbezeichnung',
    'Alter',
    'Erscheinungsjahr',
    'Destillationsdatum',
    'Abfülldatum',
    'Alkohol %',
    'Flaschentyp',
    'Größe ml',
    'Kaufdatum',
    'Kaufpreis',
    'Währung',
    'Händler',
    'Kommentar',
    'Whiskybase',
    'Flaschenfotos (Pfade)',
    'Dateianhaenge (Pfade)',
    'Öffnungsdatum',
    'Leerdatum',
    'Abfüllungstags',
    'Flaschentags',
    'Farbstoff',
    'Kühlfiltrierung',
    'Fassstärke',
    'Einzelfassabfüllung',
    'Label',
    'Abgefüllt für',
    'Zielmarkt',
    'Individuelle Flaschennummer',
    'Standardsortiment',
  ]];
  for (const b of db.bottlings) {
    for (const bottle of b.bottles) {
      rows.push([
        bottle.inventoryNumber,
        EXPORT_STATUS_LABELS[bottle.status],
        bottlingDistilleryIds(b).map(id => ds.get(id) || id).join(' | '),
        b.whiskyType,
        b.brand,
        b.bottler,
        b.compositionComplete,
        b.name,
        b.subtitle,
        b.ageYears,
        b.releaseYear,
        b.distillationYear != null && !b.distillationDate && !b.distillationDates?.length ? b.distillationYear : distillationPeriodText(b) || null,
        b.bottlingDate || b.bottlingYear,
        b.abv,
        bottle.volumeType === 'sample' ? 'Sample' : 'Normal',
        bottle.volumeMl ?? (bottle.volumeType === 'sample' ? null : b.volumeMl),
        bottle.purchaseDate,
        bottle.purchasePrice,
        bottle.currency,
        bottle.merchant,
        bottle.comment,
        safeWhiskybaseUrl(b),
        (bottle.photos || []).flatMap(p => [
          p.path,
          p.cutout?.path,
          p.adjustment?.path,
          p.cutout?.adjustment?.path,
        ].filter(Boolean)).join(' | '),
        (bottle.files || []).map(f => f.path).join(' | '),
        bottle.openedAt,
        bottle.emptiedAt,
        (b.tags || []).join(' | '),
        (bottle.tags || []).join(' | '),
        b.coloured,
        b.chillFiltered,
        b.caskStrength,
        b.singleCask,
        b.label,
        b.bottledFor,
        b.market,
        bottle.bottleNumber,
        b.coreRange,
      ]);
    }
  }
  return rows;
}

/**
 * Exports the common collection list as semicolon-delimited UTF-8 CSV.
 * @return {!Object} CSV attachment descriptor.
 */
export function exportCsv() {
  return {
    filename: 'whisky-sammlung.csv',
    type: 'text/csv; charset=utf-8',
    bytes: csv(collectionRows()),
  };
}

/**
 * Exports the same collection list as a native Excel workbook.
 * @return {!Object} XLSX attachment descriptor.
 */
export function exportXlsx() {
  return {
    filename: 'whisky-sammlung.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: xlsx(collectionRows()),
  };
}

/**
 * The manual download uses exactly the same readable ZIP builder as the
 * scheduler.
 *
 * @param {!Object} req Incoming HTTP request.
 * @return {!Object} Temporary ZIP file descriptor marked for cleanup after download.
 */
export function exportZip(req) {
  authorizeAdmin(req);
  let password;
  try {password = readBackupPassword();}
  catch (error) {
    throw fail(error.message, 409, "api.errors.invalidBackupPassword");
  }
  fs.mkdirSync(BACKUP_DIR, {recursive: true, mode: 0o700});
  const id = crypto.randomUUID();
  const timestamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, '-');
  const filename = `whisky-backup-${timestamp}-${id.slice(0, 8)}.zip`;
  const temporary = path.join(BACKUP_DIR, `.download-${id}.zip`);
  try {
    read(); // Resolve pending multi-file commits before archiving.
    writeReadableZip(ROOT, temporary, password);
    inspectReadableZip(temporary, null, password);
    return {filename, type: 'application/zip', path: temporary, cleanup: true};
  } catch (error) {
    fs.rmSync(temporary, {force: true});
    throw error;
  }
}
