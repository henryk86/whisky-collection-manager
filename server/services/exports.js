import {bottlingDistilleryIds} from '../../shared/collection-selectors.js';
import {BOTTLE_STATUS_DEFINITIONS, isBottleStatus, VOLUME_TYPE, WHISKY_TYPE_LABELS} from '../../shared/bottle-status.js';
import {distillationPeriodText} from '../../shared/bottling-properties.js';
import {exportLocalization} from '../exports/localization.js';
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
/**
 * Projects the collection into a common list used by CSV and Excel.
 *
 * @param {ReturnType<typeof exportLocalization>} locale Selected export language and formatters.
 * @return {Array<Array<string|number|boolean|null|undefined>>} Header and one row per physical bottle.
 */
function collectionRows(locale) {
  const {t, date} = locale;
  const db = read();
  const ds = new Map(db.distilleries.map(d => [d.id, d.name]));
  /** @type {Array<Array<string|number|boolean|null|undefined>>} */
  const rows = [[
    t('forms.bottle.inventoryNumber'),
    t('forms.bottle.statusLabel'),
    t('settings.navigation.distilleries'),
    t('forms.bottling.whiskyCategory'),
    t('exports.columns.brand'),
    t('forms.bottling.bottler'),
    t('exports.columns.compositionComplete'),
    t('imports.preview.name'),
    t('exports.columns.subtitle'),
    t('forms.bottling.ageYears'),
    t('forms.bottling.releaseYear'),
    t('forms.bottling.distillationDate'),
    t('forms.bottling.bottlingDate'),
    t('exports.columns.abv'),
    t('forms.bottle.type'),
    t('exports.columns.volume'),
    t('forms.bottle.purchaseDate'),
    t('forms.bottle.purchasePrice'),
    t('forms.bottle.currency'),
    t('forms.bottle.seller'),
    t('detail.fields.comment'),
    t('exports.columns.whiskybase'),
    t('exports.columns.photoPaths'),
    t('exports.columns.documentPaths'),
    t('forms.bottle.openingDate'),
    t('forms.bottle.emptyDate'),
    t('exports.columns.bottlingTags'),
    t('exports.columns.bottleTags'),
    t('bottling.properties.coloured.label'),
    t('bottling.properties.chillFiltered.label'),
    t('bottling.properties.caskStrength.label'),
    t('bottling.properties.singleCask.label'),
    t('forms.bottling.label'),
    t('forms.bottling.bottledFor'),
    t('forms.bottling.market'),
    t('forms.bottle.bottleNumber'),
    t('bottling.properties.coreRange.label'),
  ]];
  for (const b of db.bottlings) {
    for (const bottle of b.bottles) {
      rows.push([
        bottle.inventoryNumber,
        isBottleStatus(bottle.status) ? t(BOTTLE_STATUS_DEFINITIONS[bottle.status].key) : '',
        bottlingDistilleryIds(b).map(id => ds.get(id) || id).join(' | '),
        Object.hasOwn(WHISKY_TYPE_LABELS, b.whiskyType) ? WHISKY_TYPE_LABELS[b.whiskyType] : b.whiskyType,
        b.brand,
        b.bottler,
        b.compositionComplete,
        b.name,
        b.subtitle,
        b.ageYears,
        b.releaseYear,
        b.distillationYear != null && !b.distillationDate && !b.distillationDates?.length ? b.distillationYear : distillationPeriodText(b).split(', ').map(value => date(value)).join(', ') || null,
        date(b.bottlingDate) || b.bottlingYear,
        b.abv,
        t(bottle.volumeType === VOLUME_TYPE.SAMPLE ? 'imports.bottles.sample' : 'imports.bottles.standard'),
        bottle.volumeMl ?? (bottle.volumeType === VOLUME_TYPE.SAMPLE ? null : b.volumeMl),
        date(bottle.purchaseDate),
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
        date(bottle.openedAt),
        date(bottle.emptiedAt),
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
 * @param {string|null=} language Selected application language.
 * @return {!Object} CSV attachment descriptor.
 */
export function exportCsv(language) {
  const locale = exportLocalization(language);
  return {
    filename: `${locale.t('exports.collection.filename')}.csv`,
    type: 'text/csv; charset=utf-8',
    bytes: csv(collectionRows(locale), locale),
  };
}

/**
 * Exports the same collection list as a native Excel workbook.
 * @param {string|null=} language Selected application language.
 * @return {!Object} XLSX attachment descriptor.
 */
export function exportXlsx(language) {
  const locale = exportLocalization(language);
  return {
    filename: `${locale.t('exports.collection.filename')}.xlsx`,
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: xlsx(collectionRows(locale), {sheetName: locale.t('navigation.collection'), truncatedSuffix: locale.t('exports.collection.truncated')}),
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
