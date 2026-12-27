import {startCheck, readCheck, removeUnusedImage} from '../services/inventory-check.js';
import * as settings from '../services/settings.js';

/**
 * Collection-wide configuration and saved-view routes.
 * @type {import('./contract.js').ApiRoute[]}
 */
export const settingsRoutes = [
  {
    method: 'DELETE', path: /^\/api\/inventory-check\/([a-f0-9-]+)\/images\/([a-f0-9-]+)$/,
    /** Deletes one image authorized by a completed report.
     * @param {string[]} args Opaque job and image identifiers.
     * @param {unknown} _body No client path is consumed.
     * @param {import('node:http').IncomingMessage} req Administrator request.
     * @return {ReturnType<typeof removeUnusedImage>} Updated storage totals.
     */
    run: (args, _body, req) => removeUnusedImage(req, args[0], args[1]),
  },
  {
    method: 'POST', path: /^\/api\/inventory-check$/,
    /** Starts a read-only scan.
     * @param {string[]} _args No captures.
     * @param {Record<string,unknown>} body Scan options.
     * @param {import('node:http').IncomingMessage} req Administrator request.
     * @return {{id:string}} Polling handle.
     */
    run: (_args, body, req) => startCheck(req, body?.deep === true),
  },
  .../** @type {const} */ (['GET', 'DELETE']).map(method => ({
    method, path: /^\/api\/inventory-check\/([a-f0-9-]+)$/,
    /** Reads or cancels an owned check.
     * @param {string[]} args Job identifier.
     * @param {unknown} _body No request payload.
     * @param {import('node:http').IncomingMessage} req Administrator request.
     * @return {ReturnType<typeof readCheck>} Job state.
     */
    run: (args, _body, req) => readCheck(req, args[0], method === 'DELETE'),
  })),
  {
    method: 'PATCH',
    path: /^\/api\/settings$/,
    /**
     * Persists collection-wide settings independently of physical bottle records.
     *
     * @param {string[]} _args Unused route captures.
     * @param {*} body Untrusted JSON: Settings changes.
     * @param {import('node:http').IncomingMessage} req Request carrying the edit condition.
     * @return {ReturnType<typeof settings.updateSettings>} Updated collection settings.
     */
    run: (_args, body, req) => settings.updateSettings(body, req.headers['if-match']),
  },
  {
    method: 'PUT', path: /^\/api\/settings\/categories$/,
    /**
     * Persists the collection-local category catalog.
     * @param {string[]} _args Unused captures.
     * @param {*} body Untrusted category request.
     * @param {import('node:http').IncomingMessage} req Conditional request.
     * @return {ReturnType<typeof settings.updateCategories>} Persisted category settings.
     */
    run: (_args, body, req) => settings.updateCategories(body, req.headers['if-match']),
  },
  {
    method: 'PUT',
    path: /^\/api\/settings\/saved-views$/,
    /**
     * Replaces the saved collection view configurations.
     *
     * @param {string[]} _args Unused route captures.
     * @param {*} body Untrusted JSON: Saved-view configurations.
     * @param {import('node:http').IncomingMessage} req Request carrying the edit condition.
     * @return {ReturnType<typeof settings.updateSavedViews>} Updated saved views.
     */
    run: (_args, body, req) => settings.updateSavedViews(body, req.headers['if-match']),
  },
];
