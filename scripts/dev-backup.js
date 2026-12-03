/** Local development backup configuration. Never imported by production startup. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {ensureDurableDirectory, writeDurableFile} from '../shared/durable-files.js';

/**
 * Provisions private, persistent local backup credentials before server modules capture configuration.
 * Explicit operator configuration takes precedence; production is never provisioned here.
 * @param {string} dataRoot Configured application data root.
 * @param {NodeJS.ProcessEnv=} env Environment to configure before starting the server.
 * @return {string|null} Location of the administrator key, or null for a supplied environment token or production.
 * @throws {Error} If an explicitly configured or existing administrator key is unreadable or too short.
 */
export function prepareDevelopmentBackup(dataRoot, env = process.env) {
  if (env.NODE_ENV === 'production') return null;
  const localControl = path.join(path.resolve(dataRoot), 'backups', 'control');
  if (!env.BACKUP_CONTROL_DIR) env.BACKUP_CONTROL_DIR = localControl;
  ensureDurableDirectory(env.BACKUP_CONTROL_DIR);
  if (!env.BACKUP_ADMIN_TOKEN_FILE && !env.BACKUP_ADMIN_TOKEN) {
    ensureDurableDirectory(localControl);
    const filename = path.join(localControl, 'backup-admin-token');
    if (!fs.existsSync(filename)) {
      try {writeDurableFile(filename, `${crypto.randomBytes(32).toString('hex')}\n`, {exclusive: true});}
      catch (error) {if (error.code !== 'EEXIST') throw error;}
    }
    env.BACKUP_ADMIN_TOKEN_FILE = filename;
  }
  const filename = env.BACKUP_ADMIN_TOKEN_FILE ? path.resolve(env.BACKUP_ADMIN_TOKEN_FILE) : null;
  const token = filename ? fs.readFileSync(filename, 'utf8').trim() : String(env.BACKUP_ADMIN_TOKEN || '').trim();
  if (token.length < 24) throw Error('Backup administrator key must contain at least 24 characters. Check BACKUP_ADMIN_TOKEN or BACKUP_ADMIN_TOKEN_FILE.');
  return filename;
}
