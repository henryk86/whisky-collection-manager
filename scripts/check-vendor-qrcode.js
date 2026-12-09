/** @fileoverview Verifies the pinned, browser-adapted QR encoder and optionally its upstream sources. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const directory = fileURLToPath(new URL('../public/js/vendor/qrcode/', import.meta.url));
const provenance = JSON.parse(fs.readFileSync(path.join(directory, 'provenance.json'), 'utf8'));

/**
 * Computes the portable SHA-256 hash of a vendored text file, independent of checkout line endings.
 * @param {string} filename Absolute source path.
 * @return {string} Hex digest of LF-normalized UTF-8 bytes.
 */
function textHash(filename) {
  return crypto.createHash('sha256').update(fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
}

/**
 * Checks the complete pinned file list; missing or changed files fail verification.
 * @param {string} root Package directory.
 * @param {Record<string, string>} expected Expected paths and SHA-256 hashes.
 */
function verify(root, expected) {
  for (const [filename, hash] of Object.entries(expected)) {
    if (!/^[\w./-]+$/.test(filename) || filename.split('/').includes('..') || !/^[a-f0-9]{64}$/.test(hash) || textHash(path.join(root, filename)) !== hash) {
      throw new Error(`QR vendor integrity mismatch: ${filename}`);
    }
  }
}

const localFiles = ['LICENSE-APACHE.txt', 'LICENSE-MIT.txt', 'encoder.d.mts', 'encoder.mjs'];
const upstreamFiles = ['LICENSE', 'package.json', ...['QR8bitByte', 'QRBitBuffer', 'QRErrorCorrectLevel', 'QRMaskPattern', 'QRMath', 'QRMode', 'QRPolynomial', 'QRRSBlock', 'QRUtil', 'index'].map(name => `vendor/QRCode/${name}.js`)];
if (provenance.schema !== 1 || provenance.package !== 'qrcode-terminal' || provenance.hashAlgorithm !== 'sha256' || provenance.textNormalization !== 'LF' ||
    JSON.stringify(Object.keys(provenance.localFiles).sort()) !== JSON.stringify(localFiles.sort()) ||
    JSON.stringify(Object.keys(provenance.upstreamFiles).sort()) !== JSON.stringify(upstreamFiles.sort()) ||
    JSON.stringify(fs.readdirSync(directory).sort()) !== JSON.stringify([...localFiles, 'provenance.json'].sort())) {
  throw new Error('Invalid QR vendor provenance or unexpected vendored files');
}
verify(directory, provenance.localFiles);
if (process.argv.length > 2) {
  if (process.argv.length !== 4 || process.argv[2] !== '--upstream') throw new Error('Usage: node scripts/check-vendor-qrcode.js [--upstream <extracted package directory>]');
  const upstream = path.resolve(process.argv[3]);
  const metadata = JSON.parse(fs.readFileSync(path.join(upstream, 'package.json'), 'utf8'));
  if (metadata.name !== provenance.package || metadata.version !== provenance.version) throw new Error('Unexpected upstream QR package identity');
  verify(upstream, provenance.upstreamFiles);
  console.log('QR upstream source integrity OK.');
}
console.log(`QR vendor integrity OK: ${provenance.package}@${provenance.version}.`);
