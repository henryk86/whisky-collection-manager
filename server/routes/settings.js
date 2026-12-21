import * as settings from '../services/settings.js';

/**
 * Collection-wide configuration and saved-view routes.
 * @type {import('./contract.js').ApiRoute[]}
 */
export const settingsRoutes = [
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
