import * as distilleries from '../services/distilleries.js';
import {findDistilleryLocations} from '../services/distillery-geocoding.js';

/**
 * Distillery catalog and geocoding routes.
 * @type {import('./contract.js').ApiRoute[]}
 */
export const distilleriesRoutes = [
  {
    method: 'POST',
    path: /^\/api\/map\/find-distillery$/,
    /**
     * Requests geocoding candidates for the supplied distillery metadata.
     *
     * @param {string[]} _args Unused route captures.
     * @param {*} body Untrusted JSON: Distillery search fields.
     * @return {ReturnType<typeof findDistilleryLocations>} Location search results.
     */
    run: (_args, body) => findDistilleryLocations(body),
  },
  {
    method: 'POST',
    path: /^\/api\/distilleries$/,
    status: 201,
    /**
     * Creates a distillery reference that can be linked to releases.
     *
     * @param {string[]} _ Unused route captures.
     * @param {*} body Untrusted JSON: Distillery metadata.
     * @return {ReturnType<typeof distilleries.createDistillery>} Created distillery.
     */
    run: (_, body) => distilleries.createDistillery(body),
  },
  {
    method: 'GET', path: /^\/api\/distilleries\/([\w-]+)$/,
    compressible: true,
    revisionDomains: ['collection'],
    /**
     * Loads a single editable catalog entry, rather than validators for the whole catalog.
     * @param {string[]} items Captured distillery identifier.
     * @return {ReturnType<typeof distilleries.getDistillery>} Current entry.
     */
    run: ([id]) => distilleries.getDistillery(id),
  },
  {
    method: 'PATCH',
    path: /^\/api\/distilleries\/([\w-]+)$/,
    /**
     * Updates the metadata of the selected distillery reference.
     *
     * @param {string[]} items Captured distillery identifier or route value.
     * @param {*} body Untrusted JSON: Distillery changes.
     * @param {import('node:http').IncomingMessage} req Request carrying the edit condition.
     * @return {ReturnType<typeof distilleries.updateDistillery>} Updated distillery.
     */
    run: ([id], body, req) => distilleries.updateDistillery(id, body, req.headers['if-match']),
  },
];
