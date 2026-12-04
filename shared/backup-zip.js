/** Standard WinZip AES-256 (AE-2) ZIP32/ZIP64 backups, with streamed processing.
 * One writer for manual, scheduled, legacy-conversion and safety backups.
 * Legacy unencrypted ZIPs remain readable for migration but cannot be created.
 * File names remain visible (ZIP AES encrypts contents, not archive metadata).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BLOCK = 128 * 1024;
const MAX32 = 0xffffffff;
const MAX_ENTRIES = 20000;
export const MAX_BACKUP_CONTENT_BYTES = 64 * 1024 ** 3;
export const MAX_BACKUP_ARCHIVE_BYTES = MAX_BACKUP_CONTENT_BYTES + 256 * 1024 ** 2;
const DISK_RESERVE = 32 * 1024 ** 2;

/** @typedef {(processed: number, total: number) => void} BackupProgress */

/**
 * Rejects insufficient available disk space before starting a large write.
 * @param {string} directory Existing directory on the destination filesystem.
 * @param {number} bytes Additional bytes required.
 */
export function requireBackupSpace(directory, bytes) {
  const stat = fs.statfsSync(directory, {bigint: true});
  if (stat.bavail * stat.bsize < BigInt(Math.ceil(bytes + DISK_RESERVE))) {
    throw Object.assign(Error('Not enough free disk space for backup'), {code: 'ENOSPC'});
  }
}

/**
 * Encodes ordered ZIP64 extra-field values.
 * @param {number[]} values Values corresponding to saturated legacy header fields.
 * @return {Buffer} Extra field, or an empty buffer if ZIP64 is unnecessary.
 */
function zip64Extra(values) {
  if (!values.length) return Buffer.alloc(0);
  const extra = Buffer.alloc(4 + values.length * 8);
  extra.writeUInt16LE(1, 0);
  extra.writeUInt16LE(values.length * 8, 2);
  values.forEach((value, i) => extra.writeBigUInt64LE(BigInt(value), 4 + i * 8));
  return extra;
}

/**
 * Reads a ZIP64 integer without allowing unsafe JavaScript offsets.
 * @param {Buffer} buffer Metadata buffer.
 * @param {number} offset Byte position.
 * @return {number} Safe non-negative integer.
 */
function uint64(buffer, offset) {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('ZIP64-Wert zu groß');
  return Number(value);
}

/**
 * Resolves saturated header fields using the ZIP64 extra field in specification order.
 * @param {Buffer} extra Entry extra fields.
 * @param {number[]} legacy Legacy values, in ZIP64 field order.
 * @return {number[]} Resolved values.
 */
function zip64Values(extra, legacy) {
  let field = null;
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const key = extra.readUInt16LE(offset), size = extra.readUInt16LE(offset + 2);
    if (offset + 4 + size > extra.length) throw Error('Ungültiges ZIP-Zusatzfeld');
    if (key === 1) {
      if (field) throw Error('Doppeltes ZIP64-Feld');
      field = extra.subarray(offset + 4, offset + 4 + size);
    }
    offset += 4 + size;
  }
  if (offset !== extra.length) throw Error('Ungültiges ZIP-Zusatzfeld');
  const needed = legacy.filter(value => value === MAX32).length * 8;
  if (needed !== (field?.length || 0)) throw Error('Ungültiges ZIP64-Feld');
  let position = 0;
  return legacy.map(value => {
    if (value !== MAX32) return value;
    const result = uint64(field, position);
    position += 8;
    return result;
  });
}
const OVERHEAD = 16 + 2 + 10; // salt + verifier + HMAC-SHA1/10
const AES_EXTRA = Buffer.from([0x01, 0x99, 0x07, 0x00, 0x02, 0x00, 0x41, 0x45,
  0x03, 0x00, 0x00]);
const TABLE = Array.from({length: 256}, (_, start) => {
  let value = start;
  for (let i = 0; i < 8; i++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});
/**
 * Updates a running ZIP CRC-32 checksum over the supplied bytes.
 * @param {Uint8Array} buffer Bytes to incorporate.
 * @param {number=} previous Previous unfinalized CRC state.
 * @return {number} Unsigned updated CRC state.
 */
function crc32(buffer, previous = 0xffffffff) {
  let value = previous;
  for (const byte of buffer) value = TABLE[(value ^ byte) & 255] ^ (value >>> 8);
  return value >>> 0;
}

/**
 * Writes all bytes to a file descriptor, including retrying partial writes.
 * @param {number} fd Open file descriptor.
 * @param {Buffer} buffer Bytes to write.
 */
function write(fd, buffer) {
  let position = 0;
  while (position < buffer.length) position += fs.writeSync(fd, buffer, position, buffer.length - position);
}

/**
 * Streams a file to the supplied callback in bounded blocks, closing the descriptor even on failure.
 *
 * @param {*} file File resource to read, write or inspect.
 * @param {(chunk: Buffer) => void} callback Callback invoked by the operation.
 */
function fileContent(file, callback) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(BLOCK);
    let count;
    while ((count = fs.readSync(fd, buffer, 0, BLOCK, null)) > 0) callback(buffer.subarray(0, count));
  } finally {fs.closeSync(fd);}
}

/**
 * Rejects unsafe or out-of-scope archive entry names.
 *
 * @param {*} name Environment variable or setting name.
 * @return {boolean} True only for allowed relative backup entry names.
 */
function safeName(name) {
  return typeof name === 'string' && name.length <= 1024 && !name.includes('\\') && !name.includes('\0') &&
    !name.startsWith('/') && !name.endsWith('/') &&
    name.split('/').every(part => part && part !== '.' && part !== '..') &&
    (name === 'README.txt' || /^(data|images|documents)\/.+/.test(name));
}

/**
 * Orders the walk records using the configured comparison.
 *
 * @param {*} root Root node or directory for the operation.
 * @param {*} relative Relative path or position to resolve.
 * @return {!Array<*>} Resulting entries in their output order.
 */
function walk(root, relative) {
  const files = [];
  /**
   * Recursively enumerates backup files and rejects symbolic links.
   *
   * @param {*} name Environment variable or setting name.
   */
  const visit = (name) => {
    const absolute = path.join(root, name);
    for (const entry of fs.readdirSync(absolute, {withFileTypes: true})) {
      if (entry.isSymbolicLink()) throw Error('Sicherungsquelle enthält einen symbolischen Link. Sicherung abgebrochen.');
      const child = `${name}/${entry.name}`;
      if (!safeName(child)) throw Error('Ungültiger Dateiname in der Sicherung');
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile()) files.push({
        name: child, source: path.join(root, child),
      });
      else throw Error('Unbekannter Dateityp in der Sicherung');
    }
  };
  for (const folder of relative) if (fs.existsSync(path.join(root, folder))) visit(folder);
  if (!files.some(f => f.name === 'data/collection.json')) throw Error('Sammlung fehlt in Sicherungsquelle');
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Rejects missing or insufficiently long ZIP encryption passwords.
 *
 * @param {*} password Password or secret supplied by the caller.
 * @return {string} Unmodified password meeting the minimum length of 14 characters.
 */
function requiredPassword(password) {
  if (typeof password !== 'string' || password.length < 14) {
    throw Error('ZIP-Passwort fehlt oder ist zu kurz. In der Backup-Verwaltung mindestens 14 Zeichen festlegen.');
  }
  return password;
}

/**
 * Derives WinZip AES encryption and authentication keys from a password and salt.
 * @param {string} password Backup password.
 * @param {Buffer} salt Per-entry random salt.
 * @return {Object} Encryption and authentication state for the ZIP entry.
 */
function aes(password, salt) {
  const keys = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, 66, 'sha1');
  const cipher = crypto.createCipheriv('aes-256-ecb', keys.subarray(0, 32), null);
  cipher.setAutoPadding(false);
  const mac = crypto.createHmac('sha1', keys.subarray(32, 64));
  const verifier = keys.subarray(64, 66);
  const counter = Buffer.alloc(16);
  let unused = Buffer.alloc(0);
  /**
   * Applies the current AES counter-mode keystream to a block of input bytes.
   *
   * @param {*} data Input data to process.
   * @return {*} Output bytes with the same length as the input.
   */
  const xor = data => {
    const output = Buffer.allocUnsafe(data.length);
    let index = 0;
    if (unused.length) {
      const n = Math.min(unused.length, data.length);
      for (let j = 0; j < n; j++) output[j] = data[j] ^ unused[j];
      unused = unused.subarray(n);
      index = n;
    }
    if (index < data.length) {
      // Encrypt all CTR counters in one native AES call per streamed chunk.
      const count = Math.ceil((data.length - index) / 16);
      const counters = Buffer.allocUnsafe(count * 16);
      for (let b = 0; b < count; b++) {
        // WinZip AES uses a little-endian counter starting at 1.
        for (let i = 0; i < 16; i++) {
          counter[i]++; if (counter[i] !== 0) break;
        }
        counter.copy(counters, b * 16);
      }
      const stream = cipher.update(counters);
      const needed = data.length - index;
      for (let j = 0; j < needed; j++) output[index + j] = data[index + j] ^ stream[j];
      unused = stream.subarray(needed);
    }
    return output;
  };
  return {verifier, mac, xor};
}

/**
 * Parses the WinZip AES extra field and rejects malformed metadata.
 *
 * @param {*} extra Additional context or configuration.
 * @return {boolean} Decoded AES metadata, or null if the field is absent.
 */
function aesExtra(extra) {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const key = extra.readUInt16LE(offset), size = extra.readUInt16LE(offset + 2);
    if (offset + 4 + size > extra.length) throw Error('Ungültiges ZIP-Zusatzfeld');
    if (key === 0x9901) {
      const field = extra.subarray(offset + 4, offset + 4 + size);
      if (size !== 7 || field.readUInt16LE(0) !== 2 || field.toString('ascii', 2, 4) !== 'AE' || field[4] !== 3 || field.readUInt16LE(5) !== 0) throw Error('Nicht unterstützte ZIP-Verschlüsselung');
      return true;
    }
    offset += 4 + size;
  }
  return false;
}

/**
 * Requires a password. No plaintext ZIP can be produced by this writer.
 *
 * @param {string} sourceRoot Snapshot directory containing data, images and documents.
 * @param {string} destination Path of the new encrypted ZIP; must not already exist.
 * @param {*} password Secret supplied for authentication or encryption.
 * @param {string=} timestamp ISO timestamp written to the archive README.
 * @param {BackupProgress=} progress Reports processed plaintext bytes and total bytes.
 * @return {!Object} Written archive statistics and encryption information.
 */
export function writeReadableZip(sourceRoot, destination, password, timestamp =
  new Date().toISOString(), progress = () => {}) {
  requiredPassword(password);
  const files = walk(sourceRoot, ['data', 'images', 'documents']);
  files.unshift({
    name: 'README.txt', contents: Buffer.from(
      `WhiskyCollectionManager - passwortgeschuetzte Sicherung (AES-256)\nErstellt: ${timestamp}\n\n` +
      'data/collection.json: Sammlung (JSON)\ndata/settings.json: Sammlungseinstellungen\ndata/externalTastings.json: Externe Verkostungen\ndata/tastingFlights.json: Tasting-Flights\ndata/distilleries.json: Destillerien\ndata/warehouse.json: Lagerverwaltung (JSON, falls vorhanden)\ndata/user.json: Nutzer und Login-Konfiguration (Passwort-Hashes, falls vorhanden)\nimages/: Bilder\ndocuments/: Dokumente\n' +
      'Zum Oeffnen 7-Zip oder ein anderes WinZip-AES-256-kompatibles Programm verwenden.\n' +
      'Ohne das Backup-Passwort lassen sich die Dateien nicht entschluesseln.\n',
      'utf8'
    ),
  });
  // Plan the stored archive before opening the destination.
  if (files.length > MAX_ENTRIES) throw Error('Zu viele ZIP-Einträge');
  let offset = 0, directorySize = 0, total = 0;
  const planned = files.map(entry => {
    const name = Buffer.from(entry.name, 'utf8');
    if (name.length > 65535) throw Error('Dateiname zu lang');
    const stat = entry.source ? fs.lstatSync(entry.source) : {size: entry.contents.length};
    if ('isFile' in stat && !stat.isFile()) throw Error('Backup-Quelle hat sich verändert');
    const size = stat.size, encryptedSize = size + OVERHEAD;
    total += size;
    if (total > MAX_BACKUP_CONTENT_BYTES) throw Error('ZIP zu groß für die Prüfung');
    const large = encryptedSize >= MAX32;
    const localExtra = Buffer.concat([zip64Extra(large ? [size, encryptedSize] : []), AES_EXTRA]);
    const centralExtra = Buffer.concat([zip64Extra([
      ...(large ? [size, encryptedSize] : []), ...(offset >= MAX32 ? [offset] : []),
    ]), AES_EXTRA]);
    const result = {entry, name, size, encryptedSize, large, localExtra, centralExtra, offset};
    offset += 30 + name.length + localExtra.length + encryptedSize;
    directorySize += 46 + name.length + centralExtra.length;
    return result;
  });
  const zip64 = offset >= MAX32 || directorySize >= MAX32 || offset + directorySize + 22 >= MAX32;
  const archiveSize = offset + directorySize + (zip64 ? 98 : 22);
  if (archiveSize > MAX_BACKUP_ARCHIVE_BYTES) throw Error('ZIP-Archiv zu groß');
  requireBackupSpace(path.dirname(destination), archiveSize);
  const fd = fs.openSync(destination, 'wx', 0o600);
  const central = [];
  let processed = 0, completed = false;
  try {
    progress(0, total);
    for (const {entry, name, size, encryptedSize, large, localExtra, centralExtra, offset: entryOffset} of planned) {
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(51, 4); // ZIP AES version needed to extract
      header.writeUInt16LE(0x0801, 6); // UTF-8 and encrypted
      header.writeUInt16LE(99, 8); // WinZip AES marker
      header.writeUInt32LE(0, 14); // AE-2 CRC must be zero
      header.writeUInt32LE(large ? MAX32 : encryptedSize, 18);
      header.writeUInt32LE(large ? MAX32 : size, 22);
      header.writeUInt16LE(name.length, 26);
      header.writeUInt16LE(localExtra.length, 28);
      write(fd, header); write(fd, name); write(fd, localExtra);
      const salt = crypto.randomBytes(16), context = aes(password, salt);
      write(fd, salt); write(fd, context.verifier);
      let entryBytes = 0;
      /**
       * Encrypts archive data, updates its authentication code and writes ciphertext.
       *
       * @param {*} data Input data to process.
       */
      const encrypt = data => {
        entryBytes += data.length;
        if (entryBytes > size) throw Error('Backup-Quelle hat sich verändert');
        const ciphertext = context.xor(data);
        context.mac.update(ciphertext);
        write(fd, ciphertext);
        processed += data.length;
        progress(processed, total);
      };
      if (entry.source) fileContent(entry.source, encrypt);
      else encrypt(entry.contents);
      if (entryBytes !== size) throw Error('Backup-Quelle hat sich verändert');
      write(fd, context.mac.digest().subarray(0, 10));
      const center = Buffer.alloc(46);
      center.writeUInt32LE(0x02014b50, 0);
      center.writeUInt16LE(51, 4);
      center.writeUInt16LE(51, 6);
      center.writeUInt16LE(0x0801, 8);
      center.writeUInt16LE(99, 10);
      center.writeUInt32LE(0, 16);
      center.writeUInt32LE(large ? MAX32 : encryptedSize, 20);
      center.writeUInt32LE(large ? MAX32 : size, 24);
      center.writeUInt16LE(name.length, 28);
      center.writeUInt16LE(centralExtra.length, 30);
      center.writeUInt32LE(entryOffset >= MAX32 ? MAX32 : entryOffset, 42);
      central.push(center, name, centralExtra);
    }
    for (const chunk of central) write(fd, chunk);
    if (zip64) {
      const end64 = Buffer.alloc(56);
      end64.writeUInt32LE(0x06064b50, 0);
      end64.writeBigUInt64LE(44n, 4);
      end64.writeUInt16LE(51, 12);
      end64.writeUInt16LE(51, 14);
      end64.writeBigUInt64LE(BigInt(files.length), 24);
      end64.writeBigUInt64LE(BigInt(files.length), 32);
      end64.writeBigUInt64LE(BigInt(directorySize), 40);
      end64.writeBigUInt64LE(BigInt(offset), 48);
      write(fd, end64);
      const locator = Buffer.alloc(20);
      locator.writeUInt32LE(0x07064b50, 0);
      locator.writeBigUInt64LE(BigInt(offset + directorySize), 8);
      locator.writeUInt32LE(1, 16);
      write(fd, locator);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(zip64 ? 0xffff : files.length, 8);
    end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
    end.writeUInt32LE(zip64 ? MAX32 : directorySize, 12);
    end.writeUInt32LE(zip64 ? MAX32 : offset, 16);
    write(fd, end);
    fs.fsyncSync(fd);
    completed = true;
    return {files: files.length, bytes: archiveSize, encrypted: true};
  } finally {
    fs.closeSync(fd);
    if (!completed) fs.rmSync(destination, {force: true});
  }
}

/**
 * Reads exactly the requested byte range or rejects a truncated ZIP archive.
 * @param {number} fd Open archive file descriptor.
 * @param {number} length Number of bytes to read.
 * @param {number} offset Absolute byte offset.
 * @return {Buffer} Requested archive bytes.
 */
function readAt(fd, length, offset) {
  const buffer = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const count = fs.readSync(fd, buffer, read, length - read, offset + read);
    if (!count) throw Error('Unvollständiges ZIP-Archiv');
    read += count;
  }
  return buffer;
}

/**
 * Authenticates all AES-256 entries before accepting a backup. Supports old
 * plain ZIPs for restore.
 *
 * @param {string} archive Path of the ZIP file to verify.
 * @param {?string=} extractTo Destination directory for extraction, or null for verification only.
 * @param {string=} password Secret supplied for authentication or encryption.
 * @param {BackupProgress=} progress Reports verified plaintext bytes and total bytes.
 * @return {!Object} Verified archive entry count, byte count and encryption flag.
 */
export function inspectReadableZip(archive, extractTo = null, password = '', progress = () => {}) {
  const fd = fs.openSync(archive, 'r');
  const entries = [], seen = new Set();
  let extracted = false, encrypted = false;
  try {
    const fileSize = fs.fstatSync(fd).size;
    if (fileSize < 22) throw Error('Unvollständiges ZIP');
    const end = readAt(fd, 22, fileSize - 22);
    if (end.readUInt32LE(0) !== 0x06054b50 || end.readUInt16LE(20) !== 0) throw Error('ZIP-Ende fehlt');
    if (fileSize > MAX_BACKUP_ARCHIVE_BYTES || end.readUInt16LE(4) || end.readUInt16LE(6)) throw Error('ZIP-Verzeichnis ungültig');
    let count = end.readUInt16LE(10), centralSize = end.readUInt32LE(12), centralOffset = end.readUInt32LE(16);
    let directoryEnd = fileSize - 22;
    if (count === 0xffff || centralSize === MAX32 || centralOffset === MAX32 || end.readUInt16LE(8) === 0xffff) {
      if (fileSize < 98) throw Error('ZIP64-Ende fehlt');
      const locator = readAt(fd, 20, fileSize - 42);
      const position = uint64(locator, 8);
      if (locator.readUInt32LE(0) !== 0x07064b50 || locator.readUInt32LE(4) !== 0 || locator.readUInt32LE(16) !== 1 || position !== fileSize - 98) throw Error('ZIP64-Locator ungültig');
      const end64 = readAt(fd, 56, position);
      if (end64.readUInt32LE(0) !== 0x06064b50 || uint64(end64, 4) !== 44 || end64.readUInt32LE(16) || end64.readUInt32LE(20)) throw Error('ZIP64-Ende ungültig');
      const count64 = uint64(end64, 32), size64 = uint64(end64, 40), offset64 = uint64(end64, 48);
      if (uint64(end64, 24) !== count64 || (count !== 0xffff && count !== count64) ||
          (end.readUInt16LE(8) !== 0xffff && end.readUInt16LE(8) !== count64) ||
          (centralSize !== MAX32 && centralSize !== size64) || (centralOffset !== MAX32 && centralOffset !== offset64)) throw Error('ZIP64-Verzeichnis widersprüchlich');
      count = count64; centralSize = size64; centralOffset = offset64; directoryEnd = position;
    } else if (end.readUInt16LE(8) !== count) throw Error('ZIP-Verzeichnis ungültig');
    if (count > MAX_ENTRIES || centralOffset + centralSize !== directoryEnd) throw Error('ZIP-Verzeichnis ungültig');
    let offset = centralOffset, totalSize = 0;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > directoryEnd) throw Error('ZIP-Verzeichnis ungültig');
      const head = readAt(fd, 46, offset);
      if (head.readUInt32LE(0) !== 0x02014b50) throw Error('ZIP-Eintrag ungültig');
      const flags = head.readUInt16LE(8), method = head.readUInt16LE(10);
      const isAes = flags === 0x0801 && method === 99;
      if (!isAes && (![0, 0x0800].includes(flags) || method !== 0)) throw Error('Nicht unterstützte ZIP-Verschlüsselung oder Kompression');
      const length = head.readUInt16LE(28), extraLen = head.readUInt16LE(30), comment = head.readUInt16LE(32);
      if (offset + 46 + length + extraLen + comment > directoryEnd || head.readUInt16LE(34) !== 0) throw Error('ZIP-Verzeichnis ungültig');
      const name = readAt(fd, length, offset + 46).toString('utf8');
      const extra = readAt(fd, extraLen, offset + 46 + length);
      if (isAes !== aesExtra(extra)) throw Error('ZIP-AES-Feld fehlt oder ist ungültig');
      const [size, compressed, localOffset] = zip64Values(extra, [head.readUInt32LE(24), head.readUInt32LE(20), head.readUInt32LE(42)]);
      const crc = head.readUInt32LE(16);
      if (!safeName(name) || seen.has(name)) throw Error('Unsicherer oder doppelter ZIP-Dateiname');
      if (isAes && (compressed !== size + OVERHEAD || crc !== 0)) throw Error('ZIP-AES-Größe ungültig');
      if (!isAes && compressed !== size) throw Error('ZIP-Größe ungültig');
      seen.add(name);
      totalSize += size;
      if (totalSize > MAX_BACKUP_CONTENT_BYTES) throw Error('ZIP zu groß für die Prüfung');
      if (localOffset + 30 > centralOffset) throw Error('ZIP-Datenbereich ungültig');
      const local = readAt(fd, 30, localOffset);
      const localExtraLen = local.readUInt16LE(28);
      if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(6) !== flags || local.readUInt16LE(8) !== method || local.readUInt16LE(26) !== length ||
          local.readUInt32LE(14) !== crc || localOffset + 30 + length + localExtraLen + compressed > centralOffset) throw Error('ZIP-Kopf stimmt nicht überein');
      const localName = readAt(fd, length, localOffset + 30).toString('utf8');
      const localExtra = readAt(fd, localExtraLen, localOffset + 30 + length);
      const [localSize, localCompressed] = zip64Values(localExtra, [local.readUInt32LE(22), local.readUInt32LE(18)]);
      if (localSize !== size || localCompressed !== compressed || localName !== name || isAes !== aesExtra(localExtra)) throw Error('ZIP-Dateiname oder AES-Feld ungültig');
      const start = localOffset + 30 + length + localExtraLen;
      entries.push({name, size, crc, start, isAes});
      encrypted ||= isAes;
      offset += 46 + length + extraLen + comment;
    }
    if (offset !== centralOffset + centralSize || !seen.has('data/collection.json')) throw Error('ZIP-Verzeichnis unvollständig');
    if (extractTo) {
      fs.mkdirSync(extractTo, {recursive: true, mode: 0o700});
      requireBackupSpace(extractTo, totalSize);
    }
    let processed = 0;
    progress(0, totalSize);
    for (const entry of entries) {
      let current = 0xffffffff, remaining = entry.size, position = entry.start, context;
      if (entry.isAes) {
        if (!password) throw Error('ZIP ist mit AES-256 geschützt. Bitte das Backup-Passwort eingeben.');
        const salt = readAt(fd, 16, position);
        const verifier = readAt(fd, 2, position + 16);
        context = aes(password, salt);
        if (!crypto.timingSafeEqual(verifier, context.verifier)) throw Error('Backup-Passwort falsch.');
        position += 18;
      }
      const destination = extractTo && path.join(extractTo, entry.name);
      let out;
      if (destination) {
        fs.mkdirSync(path.dirname(destination), {recursive: true, mode: 0o700});
        out = fs.openSync(destination, 'wx', 0o600);
      }
      try {
        while (remaining) {
          const bytes = Math.min(BLOCK, remaining);
          const chunk = readAt(fd, bytes, position);
          const plain = entry.isAes ? (context.mac.update(chunk), context.xor(chunk)) : chunk;
          if (!entry.isAes) current = crc32(plain, current);
          if (out !== undefined) write(out, plain);
          position += bytes; remaining -= bytes;
          processed += bytes;
          progress(processed, totalSize);
        }
      } finally {if (out !== undefined) fs.closeSync(out);}
      if (entry.isAes) {
        const expected = readAt(fd, 10, position), actual = context.mac.digest().subarray(0, 10);
        if (!crypto.timingSafeEqual(actual, expected)) throw Error(`ZIP-Authentifizierung fehlgeschlagen: ${entry.name}`);
      } else if (((current ^ 0xffffffff) >>> 0) !== entry.crc) throw Error(`ZIP-Prüfsumme ungültig: ${entry.name}`);
    }
    if (extractTo) {
      JSON.parse(fs.readFileSync(path.join(extractTo, 'data/collection.json'), 'utf8'));
      extracted = true;
    }
    return {files: entries.length, bytes: fileSize, encrypted};
  } finally {
    fs.closeSync(fd);
    if (extractTo && !extracted) fs.rmSync(extractTo, {
      recursive: true,
      force: true,
    });
  }
}
