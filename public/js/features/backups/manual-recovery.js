const key = 'wcm:manual-backup';

/** @typedef {{requestId: string, owner: string|null, handedOff: boolean}} ManualBackupRecovery */

/**
 * Reads only a tab's non-secret correlation identifier, never the admin key
 * or a download capability. An account switch must not resume another job.
 * @param {string|null} owner Current account identifier.
 * @return {ManualBackupRecovery|null} Valid recovery record for this account.
 */
export function readManualBackupRecovery(owner) {
  try {
    const record = JSON.parse(window.sessionStorage.getItem(key) || 'null');
    return record && typeof record.requestId === 'string' && /^[a-f0-9]{32}$/.test(record.requestId) && record.owner === owner &&
      typeof record.handedOff === 'boolean' ? {requestId: record.requestId, owner, handedOff: record.handedOff} : null;
  } catch {return null;}
}

/**
 * Persists the job correlation, including whether the native browser download
 * was already initiated. Browser storage may be forbidden.
 * @param {ManualBackupRecovery} record Current recovery metadata.
 * @return {boolean} Whether the metadata is available across a page reload.
 */
export function rememberManualBackup(record) {
  try {window.sessionStorage.setItem(key, JSON.stringify(record)); return true;}
  catch {return false;}
}

/**
 * Removes only the matching record, avoiding a stale poll clearing a newer job.
 * @param {ManualBackupRecovery} record Completed or definitively failed job.
 */
export function forgetManualBackup(record) {
  if (readManualBackupRecovery(record.owner)?.requestId !== record.requestId) return;
  try {window.sessionStorage.removeItem(key);} catch {}
}

/**
 * Creates a non-secret identifier before submitting the start request, so a
 * reload that loses its HTTP response can still recover the exact server job.
 * @param {string|null} owner Current account identifier.
 * @return {ManualBackupRecovery} New tab-scoped request record.
 */
export function newManualBackupRecovery(owner) {
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return {requestId, owner, handedOff: false};
}
