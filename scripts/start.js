#!/usr/bin/env node
/** Cross-platform local startup: install only missing dependencies, prepare
 * offline cutout assets, provision initial local TLS and launch the server.
 * The Docker supervisor has its own build-time setup and is not changed here.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifyOfflineBundle} from './offline-bundle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Reads and parses a local JSON file, tolerating missing or malformed input.
 *
 * @param {*} file File resource to read, write or inspect.
 * @return {*} Parsed JSON content, or null if it cannot be read or parsed.
 */
function readJson(file) {
  try {return JSON.parse(fs.readFileSync(file, 'utf8'));}
  catch {return null;}
}

/**
 * Matches npm platform allowlists, including exclusions and the special any value.
 * @param {string[]|undefined} constraints Package platform restrictions.
 * @param {string} value Current operating system or architecture.
 * @return {boolean} Whether the package supports the platform dimension.
 */
function matchesPlatform(constraints, value) {
  if (!constraints?.length) return true;
  if (constraints.includes(`!${value}`)) return false;
  const allowed = constraints.filter(item => !item.startsWith('!'));
  return !allowed.length || allowed.includes('any') || allowed.includes(value);
}

/**
 * Use npm's installed lockfile to detect stale or partial installations.
 * Unlike blindly running npm ci at every start, this works offline after the
 * initial install and does not delete node_modules unnecessarily.
 *
 * @param {*} root Root element or directory.
 * @param {!Object=} options2 Destructured options for this operation.
 * @return {boolean} True if installed npm packages are missing or differ from the lockfile.
 */
export function needsNpmCi(root, {production = false} = {}) {
  const wanted = readJson(path.join(root, 'package-lock.json'));
  const installed = readJson(path.join(root, 'node_modules', '.package-lock.json'));
  if (!wanted?.packages || !installed?.packages) return true;
  const libc = process.platform === 'linux' ?
    (/** @type {{header: {glibcVersionRuntime?: string}}} */ (process.report.getReport()).header.glibcVersionRuntime ? 'glibc' : 'musl') : '';
  for (const [name, entry] of Object.entries(wanted.packages)) {
    if (!name.startsWith('node_modules/') || (production && entry.dev)) continue;
    // npm keeps every native variant in the project lock but installs only compatible optional packages.
    if (entry.optional && (!matchesPlatform(entry.os, process.platform) || !matchesPlatform(entry.cpu, process.arch) || !matchesPlatform(entry.libc, libc))) continue;
    // Optional transitive dependencies of foreign binaries (e.g. the WASM
    // runtime) need not be installed unless npm selected that dependency.
    if (entry.optional && !entry.os?.length && !entry.cpu?.length && !entry.libc?.length && !installed.packages[name]) continue;
    if (installed.packages[name]?.version !== entry.version) return true;
    if (!fs.existsSync(path.join(root, name, 'package.json'))) return true;
  }
  return false;
}

/**
 * Parses environment assignments from the project's optional .env file.
 * @param {string} root Project root containing the environment file.
 * @return {Record<string,string>} Parsed assignments; empty when no file exists.
 */
function readEnvFile(root) {
  /** @type {Record<string, string>} */
  const result = {};
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return result;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    result[match[1]] = value;
  }
  return result;
}

/**
 * Checks whether locally configured TLS certificates are usable.
 *
 * @param {*} root Root element or directory.
 * @param {*=} env Environment overrides read before values from the local environment file.
 * @return {(string)} Value, or false when the operation cannot proceed.
 */
export function localTlsStatus(root, env = process.env) {
  const fileEnv = readEnvFile(root);
  /**
   * Resolves a startup option, preferring process environment over the environment file.
   * @param {string} key Environment variable name.
   * @param {*} fallback Fallback when neither source defines it.
   * @return {*} Configured value or the supplied fallback.
   */
  const setting = (key, fallback) => env[key] ?? fileEnv[key] ?? fallback;
  const enabled = String(setting('HTTPS_ENABLED', 'true')).toLowerCase();
  if (enabled === 'false' || enabled === '0') return 'disabled';
  if (enabled !== 'true' && enabled !== '1') return 'configured'; // Server validates bad values.
  const key = setting('HTTPS_KEY_FILE', 'certs/server-key.pem');
  const cert = setting('HTTPS_CERT_FILE', 'certs/server-cert.pem');
  /**
   * Checks whether ready applies.
   *
   * @param {*} file File resource to read, write or inspect.
   * @return {boolean} True if the expected startup file exists and is nonempty.
   */
  const isReady = file => {
    const location = path.resolve(root, file);
    try {return fs.statSync(location).size > 0;}
    catch {return false;}
  };
  if (isReady(key) && isReady(cert)) return 'ready';
  // Never overwrite an operator-managed certificate or an externally set path.
  if (key !== 'certs/server-key.pem' || cert !== 'certs/server-cert.pem') return 'custom-missing';
  return 'missing';
}

/**
 * Resolves npm's executable and arguments without requiring a Windows command-shell workaround when npm_execpath is available.
 * @param {Object} env Environment of the startup process.
 * @return {Object} Executable and initial arguments for invoking npm.
 */
function npmCommand(env) {
  // npm supplies npm_execpath to npm run scripts. This avoids spawning
  // npm.cmd through a shell on Windows (Node 22 disallows that by default).
  const npmCli = env.npm_execpath;
  if (npmCli && fs.existsSync(npmCli)) return [process.execPath, [npmCli]];
  return [process.platform === 'win32' ? 'npm.cmd' : 'npm', []];
}

/**
 * Runs a startup subprocess in the repository environment and propagates launch or exit failures.
 *
 * @param {string} command Executable to invoke for startup.
 * @param {*} args Arguments forwarded to the operation.
 * @param {!Object} options Options controlling the operation.
 */
function defaultExecute(command, args, {root, env}) {
  const result = spawnSync(
    command,
    args,
    {
      cwd: root,
      env,
      stdio: 'inherit',
      shell: process.platform === 'win32' && command.endsWith('.cmd'),
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(command)} ${args.join(' ')} failed (${result.status ?? result.signal}).`);
}

/**
 * Exposed for deterministic tests without installing packages or downloading
 * models.
 *
 * @param {!Object=} options Optional configuration for the operation.
 */
export function prepareStartup({root = ROOT, env = process.env,
  execute = defaultExecute} = {}) {
  const production = env.NODE_ENV === 'production';
  const offline = fs.existsSync(path.join(root, '.offline')); // Fail closed if an offline bundle is incomplete.
  if (offline) verifyOfflineBundle(root);
  if (needsNpmCi(root, {production})) {
    console.log('[Start] Installing missing/stale npm dependencies...');
    const [binary, prefix] = npmCommand(env);
    // npm mutates its cache indexes even in offline mode. Always work on a
    // disposable copy so the signed offline archive stays verifiable on
    // subsequent starts, reinstalls and migrations.
    const offlineCache = offline ? fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-offline-npm-')) : null;
    try {
      if (offlineCache) fs.cpSync(path.join(root, '.offline', 'npm-cache'), offlineCache, {recursive: true});
      execute(
        binary,
        [...prefix, 'ci', ...(production ? ['--omit=dev'] : []),
        ...(offlineCache ? ['--offline', '--ignore-scripts', '--cache', offlineCache] : [])],
        {root, env}
      );
    } finally {
      if (offlineCache) fs.rmSync(offlineCache, {recursive: true, force: true});
    }
    if (needsNpmCi(root, {production})) {
      throw new Error('npm ci did not install all dependencies. Check package-lock.json and node_modules.');
    }
  }

  console.log('[Start] Checking local bottle cutout assets...');
  execute(process.execPath, ['scripts/prepare-cutout-assets.js', ...(offline ? ['--verify'] : [])], {root, env});

  if (!fs.existsSync(path.join(root, '.env')) && !production) {
    fs.copyFileSync(path.join(root, '.env.example'), path.join(root, '.env'), fs.constants.COPYFILE_EXCL);
    console.log('[Start] Created .env from .env.example.');
  }
  const tls = localTlsStatus(root, env);
  if (tls === 'custom-missing') {
    throw new Error(
      'Configured HTTPS certificate/key missing. Supply the configured files or update HTTPS_CERT_FILE and HTTPS_KEY_FILE.');
  }
  if (tls === 'missing') {
    console.log('[Start] Creating initial local HTTPS certificate...');
    execute(process.execPath, ['scripts/setup-https.js'], {root, env});
    if (localTlsStatus(root, env) !== 'ready') {
      throw new Error(
        'HTTPS setup did not create usable certificate and key files. Install mkcert or OpenSSL, then rerun npm start.');
    }
  }
}

/**
 * Starts the configured server process using the selected runtime.
 *
 * @param {!Object=} options Optional configuration for the operation.
 * @return {*} Spawned application server process.
 */
export function launchServer({root = ROOT, env = process.env} = {}) {
  const server = spawn(process.execPath, ['server/index.js'], {cwd: root, env, stdio: 'inherit'});
  for (const signal of /** @type {NodeJS.Signals[]} */ (['SIGINT', 'SIGTERM'])) {
    process.on(signal, () => server.kill(signal));
  }
  server.on(
    'error',
    error => {
      console.error(`[Start] Server failed: ${error.message}`);
      process.exitCode = 1;
    }
  );
  server.on(
    'exit',
    (code, signal) => {process.exitCode = code ?? (signal ? 1 : 0);}
  );
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    prepareStartup();
    launchServer();
  } catch (error) {
    console.error(`[Start] ${error.message}`);
    process.exitCode = 1;
  }
}
