/** Entry point: configuration, TLS and process startup only. */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import {fileURLToPath} from 'node:url';
import {createRequestHandler} from './app.js';
import {
  PORT, HOST, HTTPS_ENABLED, HTTP_ENABLED, HTTPS_PORT, HTTPS_CERT_FILE,
  HTTPS_KEY_FILE, ALLOWED_HOSTS, ALLOWED_HOST_SOURCES
} from './config.js';
export {createServer} from './app.js';
/**
 * Initializes and starts the configured HTTP and HTTPS listeners.
 *
 * @param {{liveAssets?: boolean, developmentRequest?: Function}=} options Live assets and optional local-development request middleware.
 * @return {!Array<*>} Started HTTP and HTTPS server instances.
 */
export function startServers({liveAssets = false, developmentRequest} = {}) {
  let tlsOptions;
  if (HTTPS_ENABLED) {
    if (!fs.existsSync(HTTPS_KEY_FILE) || !fs.existsSync(HTTPS_CERT_FILE)) {
      throw new Error('HTTPS-Zertifikat fehlt. Bitte npm run https:setup -- --ip <LAPTOP-IP> ausfuehren.');
    }
    tlsOptions = {
      key: fs.readFileSync(HTTPS_KEY_FILE),
      cert: fs.readFileSync(HTTPS_CERT_FILE),
    };
  }
  console.log(`Erlaubte Hosts: ${JSON.stringify([...ALLOWED_HOSTS].sort()).replace(/[\u007f-\u009f\u2028\u2029]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)}`);
  console.log(`Host-Konfiguration (Loopback immer erlaubt): ${JSON.stringify(ALLOWED_HOST_SOURCES).replace(/[\u007f-\u009f\u2028\u2029]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)}`);
  const handler = createRequestHandler({prewarmPhotos: true, liveAssets, developmentRequest});
  // Debug middleware is never loaded by the regular server entrypoint.
  const listenHost = developmentRequest ? '127.0.0.1' : HOST;
  if (developmentRequest) console.log('Debug toolbar: local loopback listener only.');
  const servers = [];
  if (HTTPS_ENABLED) {
    const secure = https.createServer(tlsOptions, handler);
    secure.listen(
      HTTPS_PORT,
      listenHost,
      () => console.log(
        `Whisky Collection Manager HTTPS: https://localhost:${HTTPS_PORT}${developmentRequest ? '' : ` (LAN: https://<LAPTOP-IP>:${HTTPS_PORT})`}`)
    );
    servers.push(secure);
  }
  if (HTTP_ENABLED) {
    const plain = http.createServer(handler);
    plain.listen(
      PORT,
      listenHost,
      () => console.log(`Whisky Collection Manager HTTP: http://localhost:${PORT}${developmentRequest ? '' : ` (LAN: http://<LAPTOP-IP>:${PORT})`}`)
    );
    servers.push(plain);
  }
  return servers;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    startServers({liveAssets: process.argv.slice(2).includes('--dev')});
  }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
