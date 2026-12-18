import * as services from '../services/cask-participations.js';

/** @type {import('./contract.js').ApiRoute[]} */
export const caskParticipationRoutes = [
  {
    method: 'GET', path: /^\/api\/cask-participations$/,
    revisionDomains: ['collection'],
    compressible: true,
    /** Returns the private cask administration projection. @return {!Object} Contracts and catalog entries. */
    run: () => services.getCaskParticipations(),
  },
  {
    method: 'POST', path: /^\/api\/cask-participations$/, status: 201,
    /** Creates a new participation.
     * @param {string[]} _ Unused captures.
     * @param {*} body Contract values.
     * @return {ReturnType<typeof services.createContract>} Saved contract.
     */
    run: (_, body) => services.createContract(body),
  },
  {
    method: 'PATCH', path: /^\/api\/cask-participations\/([\w-]+)$/,
    /** Edits contract metadata.
     * @param {string[]} ids Contract capture.
     * @param {*} body Contract values.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.editContract>} Saved contract.
     */
    run: ([id], body, req) => services.editContract(id, body, req.headers['if-match']),
  },
  {
    method: 'DELETE', path: /^\/api\/cask-participations\/([\w-]+)$/,
    /** Removes an existing contract.
     * @param {string[]} ids Contract capture.
     * @param {*} _ Unused body.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.removeContract>} Deletion result.
     */
    run: ([id], _, req) => services.removeContract(id, req.headers['if-match']),
  },
  {
    method: 'POST', path: /^\/api\/cask-participations\/([\w-]+)\/positions$/, status: 201,
    /** Adds a cask position.
     * @param {string[]} ids Contract capture.
     * @param {*} body Position values.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.savePosition>} Saved contract.
     */
    run: ([id], body, req) => services.savePosition(id, null, body, req.headers['if-match']),
  },
  {
    method: 'PATCH', path: /^\/api\/cask-participations\/([\w-]+)\/positions\/([\w-]+)$/,
    /** Updates a cask position.
     * @param {string[]} ids Contract and position captures.
     * @param {*} body Position values.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.savePosition>} Saved contract.
     */
    run: ([id, position], body, req) => services.savePosition(id, position, body, req.headers['if-match']),
  },
  {
    method: 'DELETE', path: /^\/api\/cask-participations\/([\w-]+)\/positions\/([\w-]+)$/,
    /** Removes a cask position.
     * @param {string[]} ids Contract and position captures.
     * @param {*} _ Unused body.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.removePosition>} Saved contract.
     */
    run: ([id, position], _, req) => services.removePosition(id, position, req.headers['if-match']),
  },
  {
    method: 'POST', path: /^\/api\/cask-participations\/([\w-]+)\/positions\/([\w-]+)\/deliveries$/, status: 201,
    /** Records physical bottle receipt.
     * @param {string[]} ids Contract and position captures.
     * @param {*} body Delivery values.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.receiveBottles>} Committed receipt.
     */
    run: ([id, position], body, req) => services.receiveBottles(id, position, body, req.headers['if-match']),
  },
  {
    method: 'POST', path: /^\/api\/cask-participations\/([\w-]+)\/files$/, status: 201,
    /** Uploads a contract document.
     * @param {string[]} ids Contract capture.
     * @param {*} body Document transfer.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.uploadContractFile>} Saved attachment.
     */
    run: ([id], body, req) => services.uploadContractFile(id, body, req.headers['if-match']),
  },
  {
    method: 'PATCH', path: /^\/api\/cask-participations\/([\w-]+)\/files\/([\w-]+)$/,
    /** Updates the selected participation image.
     * @param {string[]} ids Participation and file identifiers.
     * @param {{role:string|null}} body Requested image role.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.setContractImage>} Updated participation.
     */
    run: ([id, file], body, req) => services.setContractImage(id, file, body?.role, req.headers['if-match']),
  },
  {
    method: 'GET', path: /^\/api\/cask-participations\/([\w-]+)\/files\/([\w-]+)\/image$/, inlineImage: true,
    /** Reads the marked image using the standard protected inline image response.
     * @param {string[]} ids Participation and file identifiers.
     * @return {ReturnType<typeof services.previewContractImage>} Image data.
     */
    run: ([id, file]) => services.previewContractImage(id, file),
  },
  {
    method: 'GET', path: /^\/api\/cask-participations\/([\w-]+)\/files\/([\w-]+)\/preview$/, inlinePdf: true,
    /** Previews an authorized cask PDF with the same validation as bottle documents.
     * @param {string[]} ids Contract and document captures.
     * @return {ReturnType<typeof services.previewContractPdf>} PDF descriptor.
     */
    run: ([id, file]) => services.previewContractPdf(id, file),
  },
  {
    method: 'GET', path: /^\/api\/cask-participations\/([\w-]+)\/files\/([\w-]+)$/, download: true,
    /** Downloads an owned document.
     * @param {string[]} ids Contract and file captures.
     * @return {!Object} Attachment.
     */
    run: ([id, file]) => services.downloadContractFile(id, file),
  },
  {
    method: 'DELETE', path: /^\/api\/cask-participations\/([\w-]+)\/files\/([\w-]+)$/,
    /** Removes a contract document.
     * @param {string[]} ids Contract and file captures.
     * @param {*} _ Unused body.
     * @param {import('node:http').IncomingMessage} req Request validator.
     * @return {ReturnType<typeof services.removeContractFile>} Deletion result.
     */
    run: ([id, file], _, req) => services.removeContractFile(id, file, req.headers['if-match']),
  },
];
