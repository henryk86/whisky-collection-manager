/** Safe listing and removal of pre-restore archives in the application's own backup directory. */
import fs from 'node:fs';
import path from 'node:path';
import {BACKUP_DIR} from '../storage/paths.js';
import {syncDirectory} from '../../shared/durable-files.js';
import {fail} from '../domain/errors.js';

const ARCHIVE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Enumerates complete regular pre-restore archives without following symlinks.
 * @return {{id: string, createdAt: string, bytes: number}[]} Newest-first safety archives.
 */
export function listRestoreSafetyBackups() {
  let entries;
  try {entries = fs.readdirSync(BACKUP_DIR, {withFileTypes: true});}
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.flatMap(entry => {
    const match = /^pre-restore-([0-9a-f-]{36})\.zip$/i.exec(entry.name);
    if (!match || !ARCHIVE_ID.test(match[1]) || !entry.isFile()) return [];
    const filename = path.join(BACKUP_DIR, entry.name);
    const stat = fs.lstatSync(filename);
    return stat.isFile() && !stat.isSymbolicLink() ? [{id: match[1], createdAt: stat.mtime.toISOString(), bytes: stat.size}] : [];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Removes one explicitly selected regular pre-restore archive, never another backup type.
 * The owning restore service must hold its restore/deletion exclusion lock.
 * @param {string} id Untrusted UUID from the administrator API.
 * @return {{deleted: boolean}} Confirmed deletion.
 */
export function removeRestoreSafetyBackup(id) {
  if (!ARCHIVE_ID.test(id)) throw fail('Ungültige Sicherheitskopie', 400, 'api.errors.invalidRestoreID');
  const filename = path.join(BACKUP_DIR, `pre-restore-${id}.zip`);
  let stat;
  try {stat = fs.lstatSync(filename);}
  catch (error) {
    if (error.code === 'ENOENT') throw fail('Sicherheitskopie nicht gefunden', 404, 'api.errors.backupNotFound');
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw fail('Ungültige Sicherheitskopie', 400, 'api.errors.invalidRestoreID');
  fs.unlinkSync(filename);
  syncDirectory(BACKUP_DIR);
  return {deleted: true};
}
