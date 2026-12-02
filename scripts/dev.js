/** Local watch-mode entrypoint. The production entrypoint never imports this module. */
import {startServers} from '../server/index.js';

try {
  const enabled = process.env.WCM_DEBUG_TOOLBAR === 'true';
  if (enabled && process.env.NODE_ENV === 'production') throw new Error('Debug toolbar is not allowed in production.');
  const developmentRequest = enabled ? (await import('./dev-debug/server.js')).createDevelopmentRequest() : undefined;
  startServers({liveAssets: true, developmentRequest});
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
