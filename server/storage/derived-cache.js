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
