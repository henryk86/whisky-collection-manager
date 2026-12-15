import fs from 'node:fs';
import {parseEnv} from 'node:util';

/**
 * Reads an optional environment file with the same parser for launcher and server.
 * @param {string} filename Absolute or relative path to the environment file.
 * @return {Record<string, string>} Native Node environment assignments.
 * @throws {Error} If the file exists but cannot be read.
 */
export function readEnvironmentFile(filename) {
  try {return parseEnv(fs.readFileSync(filename, 'utf8'));}
  catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}
