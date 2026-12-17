import fs from 'node:fs';

/**
 * Opens a disposable private cache directory. A symlink at the cache root is
 * never followed: these files must stay outside the published resource tree.
 * @param {string} directory Absolute cache directory in the configured data root.
 */
export function ensurePrivateCacheDirectory(directory) {
  fs.mkdirSync(directory, {recursive: true, mode: 0o700});
  if (!fs.lstatSync(directory).isDirectory()) throw Error('Invalid derived cache directory');
}

/**
 * Identifies an application-managed, atomically published media file. Replacing
 * or writing the bytes changes the inode, size or content modification time.
 * Hardlink creation/removal during a manual backup changes ctime but not the
 * source bytes. Never use this identity for mutable in-place security stores.
 * @param {import('node:fs').BigIntStats} stat Current regular source file metadata.
 * @return {string[]} Stable content-version metadata for a cache key.
 */
export function mediaSourceVersion(stat) {
  return [String(stat.dev), String(stat.ino), String(stat.size), String(stat.mtimeNs)];
}
