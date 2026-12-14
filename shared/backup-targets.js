/**
 * Lexical validation shared by backup administration and the executing worker.
 * No trimming or filesystem access: callers keep their own input handling,
 * error contracts and independent security checks.
 */

/**
 * Accepts bounded relative paths with nonempty, non-hidden segments only.
 * @param {unknown} value Candidate destination path.
 * @return {boolean} Whether the path has safe relative syntax.
 */
export function isBackupTargetPath(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9 _./-]{1,180}$/.test(value) &&
    value.split('/').every(part => part.length > 0 && !part.startsWith('.'));
}

/**
 * Accepts only bounded Rclone connection identifiers, not full remote paths.
 * @param {unknown} value Candidate connection name.
 * @return {boolean} Whether the name has safe syntax.
 */
export function isBackupRemoteName(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/.test(value);
}
