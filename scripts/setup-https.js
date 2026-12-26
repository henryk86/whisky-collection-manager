#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {spawnSync} from 'node:child_process';
const root = process.cwd();
const certDir = path.join(root, 'certs');
const key = path.join(certDir, 'server-key.pem');
const cert = path.join(certDir, 'server-cert.pem');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: npm run https:setup -- --ip 192.168.1.50 [--hostname whisky.local]');
  process.exit(0);
}
const envPath = path.join(root, '.env');
let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : 'PORT=3100\nHOST=0.0.0.0\nWHISKY_DATA_DIR=.\n';
// Keep the configured HTTPS port when certificates are regenerated.
const portMatch = env.match(/^\s*(?:export\s+)?HTTPS_PORT\s*=\s*(.*?)\s*$/m);
let portValue = portMatch ? portMatch[1].trim() : '3543';
if ((portValue.startsWith('"') && portValue.endsWith('"')) || (portValue.startsWith("'") && portValue.endsWith("'"))) {
  portValue = portValue.slice(1, -1);
}
else {
  portValue = portValue.replace(/\s+#.*$/, '').trim();
}
const httpsPort = Number(portValue);
if (!Number.isInteger(httpsPort) || httpsPort < 1 || httpsPort > 65535) {
  throw Error('HTTPS_PORT must be an integer between 1 and 65535.');
}
const ips = ['127.0.0.1'];
const names = ['localhost'];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--ip') {
    const ip = args[++i];
    if (!ip || net.isIP(ip) === 0) {
      throw Error('--ip must be followed by a valid IP address.');
    }
    ips.push(ip);
  }
  else if (args[i] === '--hostname') {
    const name = args[++i];
    if (!name || name.length > 253 || !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(name)) {
      throw Error('Invalid hostname.');
    }
    names.push(name);
  }
  else {
    throw Error(`Unknown argument: ${args[i]}`);
  }
}
if (ips.length === 1) {
  const found = Object.values(os.networkInterfaces()).flat().filter(x => x && !x.internal && x.family === 'IPv4').map(x => x.address);
  if (found.length === 1) {
    ips.push(found[0]);
    console.log(`Detected LAN IP: ${found[0]}`);
  }
  else {
    console.warn(
      'Multiple or no LAN IPs detected. Specify --ip <laptop IP> so that the certificate works on the smartphone.');
  }
}
const sans = [...new Set([...names.map(x => 'DNS:' + x), ...ips.map(x => 'IP:' + x)])];
fs.mkdirSync(certDir, {recursive: true, });
/**
 * Runs a certificate-setup command with inherited terminal streams.
 * @param {string} binary Executable name.
 * @param {string[]} argv Command arguments.
 * @return {import('node:child_process').SpawnSyncReturns<Buffer>} Child process completion status and errors.
 */
function command(binary, argv) {
  return spawnSync(binary, argv, {stdio: 'inherit', });
}
let generatedBy = 'openssl';
const mkcert = spawnSync('mkcert', ['-version'], {stdio: 'ignore', });
if (!mkcert.error && mkcert.status === 0) {
  generatedBy = 'mkcert';
  // Requires mkcert -install on the development PC; deliberately not run
  // automatically.
  const result = command('mkcert', ['-cert-file', cert, '-key-file', key, ...names, ...ips]);
  if (result.error || result.status !== 0) {
    throw Error('The mkcert certificate could not be created.');
  }
}
else {
  const result = command(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '825',
      '-keyout',
      key,
      '-out',
      cert,
      '-subj',
      '/CN=Whisky Collection Manager',
      '-addext',
      `subjectAltName=${sans.join(',')}`,
    ]
  );
  if (result.error || result.status !== 0) {
    throw Error('OpenSSL failed. Install OpenSSL or mkcert.');
  }
}
try {
  fs.chmodSync(key, 0o600);
}
catch {
}
/**
 * Updates an existing environment assignment or appends a new assignment to the configuration text.
 * @param {string} k Environment variable name.
 * @param {string} v New environment value.
 */
function setEnv(k, v) {
  const line = `${k}=${v}`;
  const re = new RegExp(`^\\s*(?:export\\s+)?${k}\\s*=.*$`, 'm');
  env = re.test(env) ? env.replace(re, line) : env.trimEnd() + '\n' + line + '\n';
}
// Keep the TLS certificate's actual SANs in sync with the default Host
// allowlist.
setEnv('CERT_DNS_NAMES', [...new Set(names)].join(','));
setEnv('CERT_IP_ADDRESSES', [...new Set(ips)].join(','));
setEnv('HTTPS_ENABLED', 'true');
setEnv('HTTPS_PORT', String(httpsPort));
setEnv('HTTPS_CERT_FILE', 'certs/server-cert.pem');
setEnv('HTTPS_KEY_FILE', 'certs/server-key.pem');
// No insecure HTTP endpoint after setup; can be deliberately enabled later.
setEnv('HTTP_ENABLED', 'false');
fs.writeFileSync(envPath, env.endsWith('\n') ? env : env + '\n');
console.log(`\nCertificate created (${generatedBy}). HTTPS enabled and HTTP disabled in .env.`);
console.log('Start the server: npm start');
console.log(`URL: https://${ips.at(-1)}:${httpsPort}/`);
if (generatedBy === 'mkcert') {
  console.log(
    'IMPORTANT: Run mkcert -install on the laptop and install the root CA as trusted on the smartphone.');
}
else {
  console.log(
    'WARNING: Self-signed certificate. The browser will reject it unless it is explicitly trusted; camera/scanner availability is then not guaranteed. mkcert is recommended.');
}
console.log('Regenerate the certificate when the IP address or hostname changes. Never upload private keys.');
