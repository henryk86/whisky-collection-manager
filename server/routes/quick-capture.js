import {getCaptureProfiles, putCaptureProfiles, repairCaptureProfile} from '../services/quick-capture-profiles.js';
import {startCapture, joinCapture, readCapture, readCaptureStatus, updateCaptureDevice, enqueueCapture, completeCapture, disconnectCapture, closeCapture, listCaptureSessions, removeCaptureSession} from '../services/quick-capture.js';

/** @type {import('./contract.js').ApiRoute[]} */
export const quickCaptureRoutes = [
  {method: 'GET', path: /^\/api\/quick-capture\/profiles$/,
    /**
     * Reads account-scoped entry profiles independently of pairing credentials.
     * @param {string[]} _ Unused route captures.
     * @param {unknown} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof getCaptureProfiles>} Profile list and edit revision.
     */
    run: (_, body, request) => getCaptureProfiles(request)},
  {method: 'PUT', path: /^\/api\/quick-capture\/profiles$/,
    /**
     * Persists validated entry profiles without touching the live capture session.
     * @param {string[]} _ Unused route captures.
     * @param {unknown} body Submitted profile configuration.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof putCaptureProfiles>} Persisted profiles and revision.
     */
    run: (_, body, request) => putCaptureProfiles(request, body)},
  {method: 'PUT', path: /^\/api\/quick-capture\/profiles\/repair$/,
    /**
     * Explicitly replaces one damaged profile after an account-scoped revision check.
     * @param {string[]} _ Unused route captures.
     * @param {unknown} body Proposed repaired profile and original record index.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof repairCaptureProfile>} Updated profile list.
     */
    run: (_, body, request) => repairCaptureProfile(request, body)},
  {method: 'GET', path: /^\/api\/quick-capture\/sessions$/,
    /**
     * Lists sessions visible to the account or administrator.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Incoming application request.
     * @return {ReturnType<typeof listCaptureSessions>} Public session metadata.
     */
    run: (_, body, request) => listCaptureSessions(request)},
  {method: 'DELETE', path: /^\/api\/quick-capture\/sessions\/([a-f0-9-]{32,36})$/,
    /**
     * Ends a session within the authorized management scope.
     * @param {string[]} captures Public session identifier.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Incoming application request.
     * @return {ReturnType<typeof removeCaptureSession>} Closure confirmation.
     */
    run: ([id], body, request) => removeCaptureSession(request, id)},
  {method: 'POST', path: /^\/api\/quick-capture\/start$/, status: 201,
    /**
     * Starts a private capture workflow.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof startCapture>} Pairing credentials.
     */
    run: (_, body, request) => startCapture(request)},
  {method: 'POST', path: /^\/api\/quick-capture\/join$/,
    /**
     * Pairs a mobile receiver.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Pairing code.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof joinCapture>} Receiver credential.
     */
    run: (_, body, request) => joinCapture(request, body?.code, body)},
  {method: 'GET', path: /^\/api\/quick-capture$/, revisionDomains: ['collection', 'warehouse'],
    /**
     * Reads the current queue.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof readCapture>} Queue snapshot.
     */
    run: (_, body, request) => readCapture(request)},
  {method: 'GET', path: /^\/api\/quick-capture\/status$/, revisionDomains: ['collection'],
    /**
     * Reads the compact peer status and pending bottle count for the global header.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof readCaptureStatus>} Header status.
     */
    run: (_, body, request) => readCaptureStatus(request)},
  {method: 'POST', path: /^\/api\/quick-capture\/items$/,
    /**
     * Appends a confirmed bottle creation.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Physical bottle identity.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof enqueueCapture>} Queue snapshot.
     */
    run: (_, body, request) => enqueueCapture(request, body)},
  {method: 'POST', path: /^\/api\/quick-capture\/complete$/,
    /**
     * Completes the observed queue head.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Physical bottle identity.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof completeCapture>} Queue snapshot.
     */
    run: (_, body, request) => completeCapture(request, body?.bottleId)},
  {method: 'PATCH', path: /^\/api\/quick-capture\/receiver$/,
    /**
     * Changes the receiver's optional display name.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Device information.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof updateCaptureDevice>} Queue snapshot.
     */
    run: (_, body, request) => updateCaptureDevice(request, body)},
  {method: 'DELETE', path: /^\/api\/quick-capture\/receiver$/,
    /**
     * Disconnects the current receiver without ending the session.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof disconnectCapture>} Disconnection confirmation.
     */
    run: (_, body, request) => disconnectCapture(request)},
  {method: 'DELETE', path: /^\/api\/quick-capture$/,
    /**
     * Ends the producer's session.
     * @param {string[]} _ Unused captures.
     * @param {Record<string, unknown>|undefined} body Unused body.
     * @param {import('node:http').IncomingMessage} request Authenticated request.
     * @return {ReturnType<typeof closeCapture>} Closure confirmation.
     */
    run: (_, body, request) => closeCapture(request)},
];
