/** Local watch-mode entrypoint. The production entrypoint never imports this module. */
import {DATA_ROOT} from '../server/config.js';
import {prepareDevelopmentBackup} from './dev-backup.js';

try {
  const enabled = process.env.WCM_DEBUG_TOOLBAR === 'true';
  if (enabled && process.env.NODE_ENV === 'production') throw new Error('Debug toolbar is not allowed in production.');
  if (process.env.NODE_ENV !== 'production') {
    const keyFile = prepareDevelopmentBackup(DATA_ROOT);
    console.log(`Local backup administrator key source: ${keyFile || 'BACKUP_ADMIN_TOKEN environment variable'}`);
    console.log('Show the backup administrator key in a local terminal: npm run --silent backup:dev-token');
  }
  // Backup services and private-path guards capture configuration when imported.
  const {startServers} = await import('../server/index.js');
  const developmentRequest = enabled ? (await import('./dev-debug/server.js')).createDevelopmentRequest() : undefined;
  startServers({liveAssets: true, developmentRequest});
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
