/** HTTP dispatch shared by all feature route modules. */
import {readJson} from '../http/request.js';
import {send, attachment, fileAttachment} from '../http/response.js';
import {fail} from '../domain/errors.js';
import {collectionETag} from '../storage/collection-store.js';
import {warehouseETag} from '../storage/warehouse-store.js';
import {resourceStamp} from '../domain/resource-revisions.js';
import {withMutationTracking} from '../domain/mutation-tracker.js';
import {authorizeRequest} from '../services/auth.js';
import {systemRoutes} from './system.js';
import {authRoutes} from './auth.js';
import {warehouseRoutes} from './warehouse.js';
import {distilleriesRoutes} from './distilleries.js';
import {settingsRoutes} from './settings.js';
import {recoveryRoutes} from './recovery.js';
import {backupsRoutes} from './backups.js';
import {stagedImagesRoutes} from './staged-images.js';
import {collectionRoutes} from './collection.js';
import {insuranceRoutes} from './insurance.js';
import {tastingsRoutes} from './tastings.js';
import {quickCaptureRoutes} from './quick-capture.js';
import {caskParticipationRoutes} from './cask-participations.js';

// First matching method and path wins. Preserve each feature's route order.
const routes = [
  ...systemRoutes,
  ...authRoutes,
  ...warehouseRoutes,
  ...distilleriesRoutes,
  ...settingsRoutes,
  ...recoveryRoutes,
  ...backupsRoutes,
  ...stagedImagesRoutes,
  ...collectionRoutes,
  ...tastingsRoutes,
  ...insuranceRoutes,
  ...quickCaptureRoutes,
  ...caskParticipationRoutes,
];

/**
 * Dispatches an already authorized API request, including conditional caching and response handling.
 * Authentication, Host and origin checks are enforced by the application request handler.
 *
 * @param {import('node:http').IncomingMessage} request Incoming request.
 * @param {import('node:http').ServerResponse} response Outgoing response.
 * @param {URL} url Parsed request URL.
 * @return {Promise<void>} Completion after writing the response; rejects with the API error on failure.
 */
export async function handleApi(request, response, url) {
  for (const route of routes) {
    if (route.method !== request.method) {
      continue;
    }
    const match = url.pathname.match(route.path);
    if (!match) {
      continue;
    }
    // The warehouse response also contains projected collection bottles.
    // Both revisions must enter its validator to avoid stale bottle labels.
    const domains = route.revisionDomains || (route.cacheResource === 'warehouse' ? ['collection', 'warehouse'] : route.cacheResource === 'collection' ? ['collection'] : []);
    const collectionTag = domains.includes('collection') ? collectionETag() : null;
    const warehouseTag = domains.includes('warehouse') ? warehouseETag() : null;
    const revisionHeaders = {
      ...(collectionTag ? {'X-WCM-Collection-Revision': resourceStamp('collection', collectionTag)} : {}),
      ...(warehouseTag ? {'X-WCM-Warehouse-Revision': resourceStamp('warehouse', warehouseTag)} : {}),
    };
    /** @type {Record<string, string>} */
    let cacheHeaders = revisionHeaders;
    if (route.method === 'GET' && route.cacheResource) {
      const etag = route.cacheResource === 'collection' ? collectionTag
        : `W/"${collectionTag.slice(3, -1)}:${warehouseTag.slice(3, -1)}"`;
      cacheHeaders = {
        ...revisionHeaders,
        'Cache-Control': 'private, no-cache',
        ETag: etag,
        Vary: 'Accept-Encoding',
        ...(route.cacheResource === 'warehouse' ? {'X-WCM-Store-ETag': warehouseTag} : {}),
      };
      const conditional = request.headers['if-none-match'];
      if (typeof conditional === 'string' &&
        (conditional.trim() === '*' || conditional.split(',').some(token => token.trim() === etag))) {
        response.writeHead(304, cacheHeaders);
        response.end();
        return;
      }
    }
    const body = ['POST', 'PATCH', 'PUT'].includes(request.method) && !route.binaryUpload && !route.skipBody ? await readJson(request) :
      undefined;
    // Reading an untrusted request body can suspend the handler while a
    // session is revoked or the login requirement changes. Recheck before
    // dispatching the mutation; the initial gate still runs before body I/O.
    if (body !== undefined) authorizeRequest(request, url);
    // Opt-in response envelope keeps the existing external API unchanged.
    // Only successfully committed store writes appear in the response.
    const wantsDelta = request.headers['x-wcm-state-delta'] === '1' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
    const tracked = wantsDelta
      ? await withMutationTracking(() => route.run(match.slice(1), body, request, response))
      : {
        value: await route.run(match.slice(1), body, request, response),
        updates: [],
      };
    if (route.streamDownload) return;
    const result = tracked.value;
    if (route.inlineImage) {
      response.writeHead(200, {
        'Content-Type': result.type, 'Content-Length': result.bytes.length,
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      });
      response.end(result.bytes);
      return;
    }
    if (route.inlinePdf) {
      return attachment(response, result, {inline: true});
    }
    if (route.download) {
      return attachment(response, result, {request: route.compressible ? request : undefined});
    }
    if (route.downloadFile) {
      return await fileAttachment(response, result);
    }
    return send(response, route.status || 200,
      wantsDelta && tracked.updates.length ? {__wcmStateDelta: 1, result, updates: tracked.updates} : result,
      'application/json; charset=utf-8', cacheHeaders || {}, route.compressible ? request : undefined);
  }
  throw fail('API-Endpunkt nicht gefunden', 404, "api.errors.apiEndpointNotFound");
}
