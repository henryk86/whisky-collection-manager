/** Explicit local command to retrieve the same administrator key as the dev server. */
import fs from 'node:fs';
import {DATA_ROOT} from '../server/config.js';
import {prepareDevelopmentBackup} from './dev-backup.js';

try {
  if (process.env.NODE_ENV === 'production') throw Error('This command is only available for local development.');
  const filename = prepareDevelopmentBackup(DATA_ROOT);
  const token = filename ? fs.readFileSync(filename, 'utf8').trim() : String(process.env.BACKUP_ADMIN_TOKEN || '').trim();
  console.log(token);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
