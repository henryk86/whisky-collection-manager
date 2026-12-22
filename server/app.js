import http from 'node:http';
import {handleApi} from './routes/index.js';
import {serveStatic, prepareBrowserBuild} from './http/static-files.js';
import {schedulePhotoPrewarm, pausePhotoPrewarm, resumePhotoPrewarm} from './http/photo-variants.js';
import {send} from './http/response.js';
import {fail} from './domain/errors.js';
import {publicErrorResponse} from './domain/public-error-response.js';
import {allowedExtensionOrigin, requireSameOriginMutation, requireAllowedHost}
  from './http/request-security.js';
import {initialize, readPhotoDisplayMaxSide} from './storage/collection-store.js';
import {initWarehouse} from './storage/warehouse-store.js';
import {initializeAuth, authorizeRequest} from './services/auth.js';
import {authorizeAdmin} from './services/backups.js';
import {RestoreGate} from './storage/restore-gate.js';
import {hasInterruptedRestore, recoverInterruptedRestore} from './storage/restore-transaction.js';
import {cleanInsuranceExports} from './services/insurance-export.js';
import {cleanManualBackups} from './services/manual-backup.js';
import {ROOT} from './storage/paths.js';
/**
 * Initializes persisted stores and returns the secured HTTP request dispatcher.
 * @param {{prewarmPhotos?: boolean, prepareAssets?: boolean, liveAssets?: boolean, developmentRequest?: Function}=} options Photo prewarming, eager production build initialization and explicit development-only live assets.
 * @return {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>} Asynchronous request handler.
 */
export function createRequestHandler({prewarmPhotos = false, prepareAssets = true, liveAssets = false, developmentRequest} = {}) {
  if (developmentRequest && (!liveAssets || process.env.NODE_ENV === 'production' || process.env.WCM_DEBUG_TOOLBAR !== 'true')) {
    throw new Error('Development diagnostics require an explicitly enabled non-production live-asset server.');
  }
  // Recovery must precede initialization: a missing live directory may be temporarily parked.
  recoverInterruptedRestore(ROOT);
  const restoreGate = new RestoreGate();
  initialize();
  cleanInsuranceExports();
  cleanManualBackups();
  initWarehouse();
  initializeAuth();
  if (liveAssets) {
    console.log('Development mode: live browser resources (no build snapshot).');
  } else if (prepareAssets) {
    const {stats} = prepareBrowserBuild();
    console.log(`Build snapshot ready: ${stats.reused} reused, ${stats.captured} captured (${stats.durationMs} ms).`);
  }
  if (prewarmPhotos) schedulePhotoPrewarm();
  return (
    /**
     * Routes an HTTP request through security checks and application handlers.
     *
     * @param {!http.IncomingMessage} request Incoming HTTP request.
     * @param {!http.ServerResponse} response Outgoing HTTP response.
     * @return {!Promise<void>} Completion of request handling.
     */
    async function handleRequest(request, response) {
      try {
        const url = requireAllowedHost(request);
        const development = developmentRequest?.(request, response, url);
        if (development?.handled) return;
        // The local image staging endpoint may be called directly by the
        // Chrome/Edge extension origins (optionally restricted by
        // EXTENSION_IDS).
        // By default any syntactically valid extension ID is permitted for
        // this staging route only, to preserve existing installations.
        // No wildcard CORS
        // headers are exposed for the collection or its files.
        const origin = request.headers.origin || '';
        const isExtension = allowedExtensionOrigin(origin);
        if (url.pathname === '/api/import-image/stage' && isExtension) {
          response.setHeader('Access-Control-Allow-Origin', origin);
          response.setHeader('Vary', 'Origin');
          response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
          response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          response.setHeader('Access-Control-Allow-Private-Network', 'true');
        }
        if (request.method === 'OPTIONS') {
          response.writeHead(url.pathname === '/api/import-image/stage' && isExtension ? 204 : 405);
          response.end();
          return;
        }
        requireSameOriginMutation(request, url, {extensionStage: url.pathname === '/api/import-image/stage'});
        if (hasInterruptedRestore(ROOT)) throw fail('Wiederherstellung muss vor weiteren Zugriffen abgeschlossen werden', 503, 'api.errors.restoreRecoveryRequired');
        authorizeRequest(request, url);
        const exclusiveRestore = request.method === 'POST' && /^\/api\/backups\/import-zip\/[\w-]+\/apply$/.test(url.pathname);
        const restoreControl = /^\/api\/backups\/import-zip\/[\w-]+(?:\/status)?$/.test(url.pathname) &&
          ((request.method === 'GET' && url.pathname.endsWith('/status')) || request.method === 'DELETE');
        if (exclusiveRestore || restoreControl) authorizeAdmin(request);
        return await restoreGate.run(exclusiveRestore, async () => {
          authorizeRequest(request, url);
          if (exclusiveRestore) {
            // HTTP reads have drained, but the independent image prewarmer may
            // still hold a source file open (notably on Windows).
            try {
              await pausePhotoPrewarm();
              await handleApi(request, response, url);
            } finally {
              resumePhotoPrewarm();
              if (prewarmPhotos && !hasInterruptedRestore(ROOT)) schedulePhotoPrewarm();
            }
            return;
          }
          if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/internal/backup/')) {
            const previousSize = prewarmPhotos && url.pathname === '/api/settings' && request.method === 'PATCH' ? readPhotoDisplayMaxSide() : null;
            await handleApi(request, response, url);
            if (prewarmPhotos && response.statusCode >= 200 && response.statusCode < 300) {
              const photoOwner = url.pathname.match(/^\/api\/(?:bottles|warehouse\/furniture)\/([\w-]+)\/photos(?:\/[\w-]+\/(?:cutout|adjustments))?$/)?.[1];
              if (photoOwner && ['POST', 'PUT'].includes(request.method)) schedulePhotoPrewarm(photoOwner);
              else if (previousSize !== null && previousSize !== readPhotoDisplayMaxSide()) schedulePhotoPrewarm();
            }
            return;
          }
          if (request.method !== 'GET') {
            throw fail('Methode nicht erlaubt', 405, 'api.errors.methodNotAllowed');
          }
          await serveStatic(request, response, url, {liveAssets, transformIndex: development?.transformIndex});
        }, restoreControl);
      }
      catch (error) {
        // Closing a download (navigation, mobile connectivity, etc.) is not
        // a server failure. Keep genuine read/stream errors visible in logs.
        const connectionClosed = ['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'EPIPE', 'ABORT_ERR'].includes(error.code);
        // A client that closes mid-upload cannot receive an error response.
        // Do not treat that normal disconnect as an internal server failure.
        const abortedUpload = connectionClosed && !request.complete && (request.aborted || request.destroyed);
        if (connectionClosed && (response.headersSent || abortedUpload)) {
          response.destroy();
          return;
        }
        if (!response.headersSent) {
          send(response, error.status || 500, publicErrorResponse(error));
        }
        else {
          response.destroy();
        }
        if (!error.status) {
          console.error(error);
        }
      }
    }
  );
}

/**
 * Creates the HTTP server using the initialized application request handler.
 * @param {{prepareAssets?: boolean, liveAssets?: boolean, developmentRequest?: Function}=} options Eager build initialization, enabled by default; live assets only by explicit opt-in.
 * @return {import('node:http').Server} Server instance; the caller starts listening.
 */
export function createServer(options = {}) {
  return http.createServer(createRequestHandler(options));
}
