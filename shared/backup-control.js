/** Shared JSON I/O for the backup service and background worker. */
import fs from 'node:fs';
import path from 'node:path';
import {writeDurableFile} from './durable-files.js';

/**
 * Reads a trusted control filename, falling back only when the directory is
 * not configured or the requested file does not exist.
 * @param {?string} directory Configured control directory.
 * @param {string} name Internal control filename.
 * @param {*} fallback Initial value for an absent file.
 * @return {*} Parsed control record.
 */
export function readBackupControlJson(directory, name, fallback) {
  if (!directory) return fallback;
  try {return JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));}
  catch (error) {if (error.code === 'ENOENT') return fallback; throw error;}
}

/**
 * Durably publishes a complete JSON control record using the existing
 * atomic file primitive. Authorization and configuration checks stay local.
 * @param {string} directory Configured control directory.
 * @param {string} name Internal control filename.
 * @param {*} value Control record.
 */
export function writeBackupControlJson(directory, name, value) {
  writeDurableFile(path.join(directory, name), JSON.stringify(value, null, 2) + '\n');
}
