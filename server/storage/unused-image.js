import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from './paths.js';
import {imageSignatureMatches} from './photos.js';

/** Identifies only single-link raster files in the real image tree. Check every
 * path component again at deletion time, including the image directory itself.
 * @param {string} relative Server-enumerated path, never a request parameter.
 * @return {string} File identity and timestamps, or empty when unsafe or missing.
 */
export function unusedImageIdentity(relative) {
  if (!/^images\/(?:[\w-]+\/)*[\w-][\w.-]*\.(?:png|jpe?g|webp|gif)$/i.test(relative)) return '';
  try {
    let directory = ROOT;
    for (const part of relative.split('/').slice(0, -1)) {
      directory = path.join(directory, part);
      if (!fs.lstatSync(directory).isDirectory()) return '';
    }
    const file = path.join(ROOT, relative);
    const stat = fs.lstatSync(file, {bigint: true});
    if (!stat.isFile() || stat.nlink !== 1n) return '';
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const current = fs.fstatSync(fd, {bigint: true});
      if (current.ino !== stat.ino || current.dev !== stat.dev) return '';
      const bytes = Buffer.alloc(12);
      const n = fs.readSync(fd, bytes, 0, bytes.length, 0);
      if (!imageSignatureMatches(path.extname(relative).slice(1).toLowerCase(), bytes.subarray(0, n))) return '';
      return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs, stat.birthtimeNs].join(':');
    } finally {fs.closeSync(fd);}
  } catch {return '';}
}
