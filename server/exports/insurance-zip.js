import fs from 'node:fs';
import crypto from 'node:crypto';
import {crc32} from 'node:zlib';

/** @typedef {{name: string, size: number, file?: string, bytes?: Buffer, sha256?: string}} EvidenceEntry */
/** @typedef {EvidenceEntry & {nameBytes: Buffer, offset: number}} PlannedEntry */

/**
 * Plans a stored ZIP64 archive without allocating any media buffers. Each file
 * uses a data descriptor, so its CRC can be calculated in a single pass.
 * @param {EvidenceEntry[]} entries Validated entries with exact byte sizes.
 * @return {{entries: PlannedEntry[], directoryOffset: number, directorySize: number, size: number}} Archive layout.
 */
export function planEvidenceZip(entries) {
  let offset = 0, directorySize = 0;
  const names = new Set();
  const planned = entries.map(entry => {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    if (!entry.name || entry.name.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\x00-\x1f]/.test(part)) || nameBytes.length > 65535 || names.has(entry.name) || !Number.isSafeInteger(entry.size) || entry.size < 0) throw Error('Invalid evidence entry');
    names.add(entry.name);
    const item = {...entry, nameBytes, offset};
    offset += 30 + nameBytes.length + 20 + entry.size + 24;
    directorySize += 46 + nameBytes.length + 28;
    return item;
  });
  const size = offset + directorySize + 56 + 20 + 22;
  if (!Number.isSafeInteger(size)) throw Error('Evidence ZIP exceeds supported file size');
  return {entries: planned, directoryOffset: offset, directorySize, size};
}

/**
 * Streams original media and ZIP64 metadata with bounded memory and incremental
 * checksums. Any missing, changed or invalid file aborts the download.
 * @param {ReturnType<typeof planEvidenceZip>} plan Archive layout.
 * @param {()=>void} verifySnapshot Checks that metadata did not change during the transfer.
 * @return {AsyncGenerator<Buffer>} Exact ZIP64 bytes.
 */
export async function* streamEvidenceZip(plan, verifySnapshot) {
  const central = [];
  for (const entry of plan.entries) {
    const {nameBytes, size, offset} = entry;
    const header = Buffer.alloc(30 + nameBytes.length + 20);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(45, 4);
    header.writeUInt16LE(0x0808, 6);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(0xffffffff, 18);
    header.writeUInt32LE(0xffffffff, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(20, 28);
    nameBytes.copy(header, 30);
    const extra = 30 + nameBytes.length;
    header.writeUInt16LE(1, extra);
    header.writeUInt16LE(16, extra + 2);
    header.writeBigUInt64LE(BigInt(size), extra + 4);
    header.writeBigUInt64LE(BigInt(size), extra + 12);
    yield header;
    let checksum = 0, length = 0;
    const hash = entry.sha256 ? crypto.createHash('sha256') : null;
    const source = entry.bytes ? [entry.bytes] : fs.createReadStream(entry.file, {highWaterMark: 256 * 1024});
    for await (const chunk of source) {
      length += chunk.length;
      if (length > size) throw Error('Evidence file size changed');
      checksum = crc32(chunk, checksum);
      hash?.update(chunk);
      yield chunk;
    }
    if (length !== size || hash && hash.digest('hex') !== entry.sha256.toLowerCase()) throw Error('Evidence file verification failed');
    const descriptor = Buffer.alloc(24);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(checksum, 4);
    descriptor.writeBigUInt64LE(BigInt(size), 8);
    descriptor.writeBigUInt64LE(BigInt(size), 16);
    yield descriptor;
    const directory = Buffer.alloc(46 + nameBytes.length + 28);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(45, 4);
    directory.writeUInt16LE(45, 6);
    directory.writeUInt16LE(0x0808, 8);
    directory.writeUInt16LE(33, 14);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(0xffffffff, 20);
    directory.writeUInt32LE(0xffffffff, 24);
    directory.writeUInt16LE(nameBytes.length, 28);
    directory.writeUInt16LE(28, 30);
    directory.writeUInt32LE(0xffffffff, 42);
    nameBytes.copy(directory, 46);
    const position = 46 + nameBytes.length;
    directory.writeUInt16LE(1, position);
    directory.writeUInt16LE(24, position + 2);
    directory.writeBigUInt64LE(BigInt(size), position + 4);
    directory.writeBigUInt64LE(BigInt(size), position + 12);
    directory.writeBigUInt64LE(BigInt(offset), position + 20);
    central.push(directory);
  }
  // Do not produce a valid final directory if the snapshot has changed.
  verifySnapshot();
  yield* central;
  const end64 = Buffer.alloc(56);
  end64.writeUInt32LE(0x06064b50, 0);
  end64.writeBigUInt64LE(44n, 4);
  end64.writeUInt16LE(45, 12);
  end64.writeUInt16LE(45, 14);
  end64.writeBigUInt64LE(BigInt(central.length), 24);
  end64.writeBigUInt64LE(BigInt(central.length), 32);
  end64.writeBigUInt64LE(BigInt(plan.directorySize), 40);
  end64.writeBigUInt64LE(BigInt(plan.directoryOffset), 48);
  yield end64;
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(plan.directoryOffset + plan.directorySize), 8);
  locator.writeUInt32LE(1, 16);
  yield locator;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0xffff, 8);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffffffff, 12);
  end.writeUInt32LE(0xffffffff, 16);
  yield end;
}
