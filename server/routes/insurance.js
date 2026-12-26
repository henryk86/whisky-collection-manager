import {cancelInsuranceExport, prepareInsuranceExport, downloadInsuranceExport} from '../services/insurance-export.js';
import {authorizeRequest} from '../services/auth.js';

/** @type {import('./contract.js').ApiRoute[]} */
export const insuranceRoutes = [
  {
    method: 'POST', path: /^\/api\/insurance\/export\/(standard|all)(-closed)?$/, binaryUpload: true, status: 201,
    /**
     * Stages a PDF and validates the current server snapshot for native ZIP64 download.
     * @param {string[]} captures Sample scope.
     * @param {*} _body Unused JSON body.
     * @param {import('node:http').IncomingMessage} req Report upload.
     * @return {ReturnType<typeof prepareInsuranceExport>} Prepared download.
     */
    run: ([scope, closedOnly], _body, req) => prepareInsuranceExport(req, scope === 'all', !closedOnly),
  },
  {
    method: 'DELETE', path: /^\/api\/insurance\/export\/([a-f0-9-]{36})$/, skipBody: true,
    /**
     * Removes an unclaimed insurance export.
     * @param {string[]} captures Prepared export identifier.
     * @param {*} _body Unused body.
     * @param {import('node:http').IncomingMessage} req Authenticated request.
     * @return {ReturnType<typeof cancelInsuranceExport>} Cleanup result.
     */
    run: ([id], _body, req) => {
      authorizeRequest(req, new URL('/api/insurance/export', 'http://localhost'));
      return cancelInsuranceExport(id);
    },
  },
  {
    method: 'GET', path: /^\/api\/insurance\/export\/([a-f0-9-]{36})$/, streamDownload: true,
    /**
     * Starts the one-use ZIP64 evidence download.
     * @param {string[]} captures Prepared export identifier.
     * @param {*} _body Unused request body.
     * @param {import('node:http').IncomingMessage} _req Authorized request.
     * @param {import('node:http').ServerResponse} response Streaming response.
     * @return {Promise<void>} Download completion.
     */
    run: ([id], _body, _req, response) => downloadInsuranceExport(id, response),
  },
];
