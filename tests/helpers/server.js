import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Every integration test uses an isolated temporary collection and a separate
 * process.
 *
 * @param {{parentDirectory?: string, prepareAssets?: boolean, measureMemory?: boolean, liveAssets?: boolean, debugToolbar?: boolean, debugConfigured?: boolean, production?: boolean, initialSetupNotice?: boolean}=} options Isolated data root, asset mode and optional memory measurement.
 * @return {!Promise<!Object>} Promise fulfilled when the operation completes.
 */
export async function startTestServer({parentDirectory = os.tmpdir(), prepareAssets = false, measureMemory = false, liveAssets = false, debugToolbar = false, debugConfigured = false, production = false, initialSetupNotice = false} = {}) {
  const dir = fs.mkdtempSync(path.join(parentDirectory, 'whisky-test-'));
  const backupControl = process.env.BACKUP_CONTROL_DIR || path.join(dir, 'backup-control');
  fs.mkdirSync(backupControl, {recursive: true});
  const passfile = path.join(backupControl, 'backup-zip-password');
  if (!fs.existsSync(passfile)) fs.writeFileSync(passfile, 'SicheresTestpasswort-2026-mindestens-14!\n', {mode: 0o600});

  let running = null;
  let disposed = false;

  /**
   * Stops the previous process before changing its fixture, then starts the
   * application against the same directory and waits for its own readiness.
   * The callback must not perform requests against the stopped server.
   * @param {Function=} prepare Optional offline fixture or backup operation.
   */
  async function restart(prepare) {
    if (disposed) throw new Error('Test server has been disposed.');
    if (running) await running.shutdown();
    running = null;
    if (prepare) await prepare();
    running = await launchTestServer(dir, backupControl, prepareAssets, measureMemory, liveAssets, {debugToolbar, debugConfigured, production});
  }

  /** Terminates the current process and removes the isolated data root. */
  async function stop() {
    disposed = true;
    if (running) await running.shutdown();
    running = null;
    fs.rmSync(dir, {recursive: true, force: true});
  }

  try {
    await restart();
    if (!initialSetupNotice) {
      // Ordinary fixtures represent installations that predate the first-run notice.
      // Keep the actual initial credentials for tests of the password-change flow.
      const file = path.join(dir, 'data', 'user.json');
      const store = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (store.setupNoticeId) {
        delete store.setupNoticeId;
        fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\n');
      }
    }
    return {
      dir,
      get base() {return running?.base;},

      get child() {return running?.child;},
      get initialPassword() {return running?.initialPassword;},
      sampleMemory: () => running.sampleMemory(),
      restart,
      stop,
    };
  }
  catch (error) {
    await stop();
    throw error;
  }
}

/** Starts one isolated server process without owning or deleting its data root. */
async function launchTestServer(dir, backupControl, prepareAssets, measureMemory, liveAssets, {debugToolbar, debugConfigured, production}) {
  // Never probe and release a "free" port before spawning the child. Parallel
  // test workers can receive the same port and accidentally hit one another's
  // server (or kill it while a request is in flight).
  const freshAccount = !fs.existsSync(path.join(dir, 'data', 'user.json'));
  const child = spawn(process.execPath, [...(measureMemory ? ['--expose-gc'] : []), 'tests/helpers/isolated-server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      BACKUP_CONTROL_DIR: backupControl,
      BACKUP_ADMIN_TOKEN: process.env.BACKUP_ADMIN_TOKEN || 'a'.repeat(64),
      WHISKY_DATA_DIR: dir,
      WCM_TEST_PREPARE_ASSETS: prepareAssets ? '1' : '0',
      WCM_TEST_MEASURE_MEMORY: measureMemory ? '1' : '0',
      WCM_TEST_LIVE_ASSETS: liveAssets ? '1' : '0',
      WCM_TEST_DEBUG_TOOLBAR: debugToolbar ? '1' : '0',
      WCM_DEBUG_TOOLBAR: debugToolbar || debugConfigured ? 'true' : 'false',
      ...(debugToolbar ? {NODE_ENV: 'development'} : production ? {NODE_ENV: 'production'} : {}),
      HOST: '127.0.0.1',
      HTTP_ENABLED: 'true',
      HTTPS_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let diagnostics = '';
  let startupOutput = '';
  let resolvePassword;
  const passwordReady = new Promise(resolve => {resolvePassword = resolve;});
  const captureStartup = chunk => {
    startupOutput = (startupOutput + chunk.toString()).slice(-4096);
    const password = startupOutput.match(/(?:initial password|Startpasswort): ([A-Za-z0-9_-]+)\r?\n/)?.[1];
    if (password) resolvePassword(password);
  };
  child.stdout.on('data', captureStartup);
  child.stderr.on('data', chunk => {diagnostics += chunk;});
  // The close event also follows a failed spawn and waits for the child's
  // stdio handles to close before the parent accesses or removes its files.
  const closed = new Promise(resolve => child.once('close', resolve));

  /** Terminates this process without removing the persisted collection. */
  async function shutdown() {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
  try {
    // Readiness is a message from THIS child after its own socket has
    // started listening, never an HTTP response from a potentially unrelated
    // process on a port that was once available.
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error(`Test server did not become ready: ${diagnostics}`)), 20000);
      /**
       * Updates the cleanup state for its caller.
       */
      function cleanup() {
        clearTimeout(timeout);
        child.off('message', onMessage);
        child.off('error', onError);
        child.off('exit', onExit);
      }

      /**
       * Settles readiness and removes the startup listeners.
       *
       * @param {Error|null} error Startup failure, or null when ready.
       * @param {number} [value] Listening port on success; omitted on failure.
       */
      function finish(error, value) {
        cleanup();
        if (error) reject(error);
        else resolve(value);
      }

      /**
       * Handles the message interaction.
       *
       * @param {*} message Message to display or use for diagnostics.
       */
      function onMessage(message) {
        if (message?.type !== 'test-server-ready') return;
        if (!Number.isInteger(message.port) || message.port < 1 || message.port > 65535) {
          finish(new Error('Test server reported an invalid port.'));
          return;
        }
        finish(null, message.port);
      }

      /**
       * Handles the error interaction.
       *
       * @param {*} error Error to handle or propagate.
       */
      function onError(error) {finish(error);}

      /**
       * Handles the exit interaction.
       *
       * @param {*} code Code used to identify a specific outcome.
       * @param {*} signal Value used by this operation.
       */
      function onExit(code, signal) {
        finish(new Error(`Test server exited before listening (${code ?? signal}): ${diagnostics}`));
      }
      child.on('message', onMessage);
      child.once('error', onError);
      child.once('exit', onExit);
    });
    let passwordTimeout;
    let initialPassword;
    try {
      if (freshAccount) initialPassword = await Promise.race([passwordReady, closed.then(() => undefined), new Promise(resolve => {passwordTimeout = setTimeout(resolve, 2000);})]);
    } finally {clearTimeout(passwordTimeout);}
    child.stdout.off('data', captureStartup);
    startupOutput = '';
    child.stdout.resume();
    async function sampleMemory() {
      if (!measureMemory) throw new Error('Memory measurement must be enabled explicitly');
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => finish(new Error('Memory sample timed out')), 10000);
        function finish(error, value) {
          clearTimeout(timeout);
          child.off('message', onMessage);
          child.off('exit', onExit);
          if (error) reject(error); else resolve(value);
        }

        function onMessage(message) {if (message?.type === 'test-memory-sample') finish(null, message.memory);}

        function onExit() {finish(new Error('Server exited during memory sample'));}
        child.on('message', onMessage);
        child.once('exit', onExit);
        child.send({type: 'test-memory-sample'}, error => {if (error) finish(error);});
      });
    }
    return {base: `http://127.0.0.1:${port}`, child, shutdown, initialPassword, sampleMemory};
  }
  catch (error) {
    await shutdown();
    throw error;
  }
}

/**
 * Loads json for server.
 *
 * @param {*} base Base used by this operation.
 * @param {string} url URL of the requested resource.
 * @param {string=} method HTTP method for the operation.
 * @param {!Object=} data Input data for the operation.
 * @return {!Promise<!Object>} Promise fulfilled when the operation completes.
 */
export async function requestJson(base, url, method = 'GET', data) {
  const response = await fetch(base + url, {
    method,
    headers: data ? {'Content-Type': 'application/json'} : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  return {status: response.status, data: await response.json()};
}
