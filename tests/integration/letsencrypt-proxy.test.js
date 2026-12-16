import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import {setTimeout as delay} from 'node:timers/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const template = fs.readFileSync(path.join(root, 'deploy/nginx-letsencrypt.conf'), 'utf8');
const entrypoint = fs.readFileSync(path.join(root, 'deploy/nginx-letsencrypt-entrypoint.sh'), 'utf8');
const hasEnvsubst = spawnSync('envsubst', ['--version'], {encoding: 'utf8'}).status === 0;
const nginxPath = spawnSync('sh', ['-c', 'command -v nginx'], {encoding: 'utf8'}).stdout?.trim();
const hasOpenSSL = spawnSync('openssl', ['version'], {encoding: 'utf8'}).status === 0;
const liveTools = hasEnvsubst && nginxPath && hasOpenSSL;

// Only relocate the two container paths. The actual startup script performs
// validation and substitution, with the installed envsubst where available.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-proxy-'));
  const cleanups = [];
  t.after(async () => {
    try {
      for (const cleanup of cleanups.reverse()) await cleanup();
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });
  const config = path.join(dir, 'conf.d/default.conf');
  fs.mkdirSync(path.join(dir, 'conf.d'));
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'template.conf'), template);
  fs.writeFileSync(path.join(dir, 'entrypoint.sh'), entrypoint
    .replace('/etc/nginx/wcm-letsencrypt.conf.template', 'template.conf')
    .replace('/etc/nginx/conf.d/default.conf', 'conf.d/default.conf'));
  const log = path.join(dir, 'nginx.log');
  const nginx = path.join(dir, 'bin/nginx');
  fs.writeFileSync(nginx, `#!/bin/sh
printf '%s\\n' "$*" >> "$NGINX_LOG"
if [ "$1" = -t ]; then
  test -s conf.d/default.conf || exit 1
  exit "\${NGINX_TEST_STATUS:-0}"
fi
`, {mode: 0o755});
  const env = {...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, LE_DOMAIN: 'whisky.example.org', LE_HTTPS_PUBLIC_PORT: '443', NGINX_LOG: log, NGINX_TEST_STATUS: '0'};
  function run(overrides = {}) {
    return spawnSync('sh', ['entrypoint.sh'], {cwd: dir, env: {...env, ...overrides}, encoding: 'utf8', timeout: 5000});
  }
  return {dir, env, config, log, nginx, run, cleanups};
}

test('proxy startup rejects invalid DNS names and ports before rendering or invoking NGINX', t => {
  const x = fixture(t);
  for (const LE_DOMAIN of ['', 'localhost', '127.0.0.1', '::1', '*.example.org', 'foo..org', '-foo.example.org', 'foo-.example.org', 'foo.example.org.', 'foo.LOCAL', 'foo.example.org:443', 'foo.example.org;return 200;', 'foo.example.org\nother.example.org', `${'a'.repeat(64)}.org`, `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.org`]) {
    const result = x.run({LE_DOMAIN});
    assert.notEqual(result.status, 0, LE_DOMAIN);
    assert.match(result.stderr, /LE_DOMAIN/);
    assert.equal(fs.existsSync(x.config), false);
    assert.equal(fs.existsSync(x.log), false);
  }
  for (const LE_HTTPS_PUBLIC_PORT of ['0', '65536', '-1', '+443', '443.0', '443;return 200;', '443\n8443', '99999999999999999999']) {
    const result = x.run({LE_HTTPS_PUBLIC_PORT});
    assert.notEqual(result.status, 0, LE_HTTPS_PUBLIC_PORT);
    assert.match(result.stderr, /LE_HTTPS_PUBLIC_PORT/);
    assert.equal(fs.existsSync(x.config), false);
    assert.equal(fs.existsSync(x.log), false);
  }
});

test('proxy renders only its two settings, validates before start and regenerates on restart', {skip: !hasEnvsubst && 'envsubst not installed'}, t => {
  const x = fixture(t);
  const domain = 'Whisky.Example.org';
  for (const [inputPort, publishedPort] of [['', '443'], ['08443', '8443'], ['65535', '65535']]) {
    const result = x.run({LE_DOMAIN: domain, LE_HTTPS_PUBLIC_PORT: inputPort});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(x.config, 'utf8'), template.replaceAll('${LE_DOMAIN}', domain).replaceAll('${LE_HTTPS_PUBLIC_PORT}', publishedPort));
  }
  assert.deepEqual(fs.readFileSync(x.log, 'utf8').trim().split('\n'), Array.from({length: 3}, () => ['-t', '-g daemon off;']).flat());
  assert.equal(fs.statSync(x.config).mode & 0o077, 0);
  fs.unlinkSync(x.log);
  const failed = x.run({NGINX_TEST_STATUS: '1'});
  assert.notEqual(failed.status, 0);
  assert.equal(fs.readFileSync(x.log, 'utf8'), '-t\n');
});

async function freePort() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  socket.close();
  await once(socket, 'close');
  return port;
}

function exchange(options, request) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(options, () => {
      if (request) socket.write(request);
      else {
        const result = {protocol: socket.getProtocol(), cipher: socket.getCipher().name};
        socket.destroy();
        resolve(result);
      }
    });
    socket.setTimeout(3000, () => socket.destroy(new Error('TLS request timeout')));
    socket.on('error', reject);
    if (request) {
      let body = '';
      socket.setEncoding('utf8');
      socket.on('data', chunk => {body += chunk;});
      socket.on('end', () => resolve(body));
    }
  });
}

// Optional real-wire coverage when the deployment tools are installed locally.
// This does not substitute for running the actual Alpine Compose service.
for (const kind of ['RSA', 'ECDSA']) {
  test(`real NGINX enforces TLS and the proxy Host boundary with ${kind}`, {skip: !liveTools && 'NGINX, envsubst or OpenSSL not installed'}, async t => {
    const x = fixture(t);
    const key = path.join(x.dir, 'key.pem');
    const cert = path.join(x.dir, 'cert.pem');
    const args = kind === 'RSA' ? ['-newkey', 'rsa:2048'] : ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'];
    const certificate = spawnSync('openssl', ['req', '-x509', ...args, '-nodes', '-days', '1', '-subj', '/CN=whisky.example.org', '-addext', 'subjectAltName=DNS:whisky.example.org,DNS:localhost', '-keyout', key, '-out', cert], {encoding: 'utf8'});
    assert.equal(certificate.status, 0, certificate.stderr);
    const pem = fs.readFileSync(cert);
    const trust = path.join(x.dir, 'trust.pem');
    fs.copyFileSync(cert, trust);
    const hosts = [];
    const upstream = https.createServer({key: fs.readFileSync(key), cert: pem}, (req, res) => {
      hosts.push(req.headers.host);
      res.end('upstream');
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    x.cleanups.push(async () => {
      const closed = once(upstream, 'close');
      upstream.closeAllConnections();
      upstream.close();
      await closed;
    });
    const port = await freePort();
    const upstreamPort = upstream.address().port;
    fs.writeFileSync(path.join(x.dir, 'template.conf'), template
      .replace('listen 8443 ssl;', `listen 127.0.0.1:${port} ssl;`)
      .replace('https://app:3543', `https://127.0.0.1:${upstreamPort}`)
      .replace('/etc/nginx/wcm-letsencrypt/current/fullchain.pem', cert)
      .replace('/etc/nginx/wcm-letsencrypt/current/privkey.pem', key)
      .replace('/etc/nginx/wcm-certs/server-cert.pem', trust)
      .replace('/dev/stdout', path.join(x.dir, 'access.log')));
    const main = path.join(x.dir, 'nginx.conf');
    fs.writeFileSync(main, `pid ${x.dir}/nginx.pid;
error_log stderr;
events { worker_connections 64; }
http {
${['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'].map(name => `    ${name}_temp_path ${x.dir}/${name}_temp;`).join('\n')}
    include ${x.dir}/conf.d/*.conf;
}
`);
    fs.writeFileSync(x.nginx, '#!/bin/sh\nexec "$TEST_NGINX" -e stderr -c "$TEST_NGINX_CONFIG" "$@"\n');
    const env = {...x.env, TEST_NGINX: nginxPath, TEST_NGINX_CONFIG: main, LE_HTTPS_PUBLIC_PORT: '8443'};
    // Prove long, valid DNS names fit the generated host map as well.
    const longName = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
    fs.writeFileSync(x.config, fs.readFileSync(path.join(x.dir, 'template.conf'), 'utf8').replaceAll('${LE_DOMAIN}', longName).replaceAll('${LE_HTTPS_PUBLIC_PORT}', '8443'));
    const longTest = spawnSync(x.nginx, ['-t'], {cwd: x.dir, env, encoding: 'utf8'});
    assert.equal(longTest.status, 0, longTest.stderr);
    const proxy = spawn('sh', ['entrypoint.sh'], {cwd: x.dir, env, stdio: ['ignore', 'ignore', 'pipe']});
    let diagnostics = '';
    proxy.stderr.on('data', chunk => {diagnostics += chunk;});
    x.cleanups.push(async () => {
      if (proxy.exitCode === null && proxy.signalCode === null) {
        const exited = once(proxy, 'exit');
        proxy.kill('SIGTERM');
        await exited;
      }
    });
    const options = {host: '127.0.0.1', port, ca: pem, servername: 'whisky.example.org'};
    const deadline = Date.now() + 5000;
    for (;;) {
      try {
        await exchange(options);
        break;
      } catch (error) {
        assert.ok(proxy.exitCode === null && Date.now() < deadline, `${error.message}\n${diagnostics}`);
        await delay(50);
      }
    }
    const prefix = kind === 'RSA' ? 'ECDHE-RSA-' : 'ECDHE-ECDSA-';
    for (const suffix of ['AES128-GCM-SHA256', 'AES256-GCM-SHA384', 'CHACHA20-POLY1305']) {
      const cipher = prefix + suffix;
      const result = await exchange({...options, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: cipher});
      assert.deepEqual(result, {protocol: 'TLSv1.2', cipher});
    }
    // Lower the test client's own security level so rejection must come
    // from NGINX, not from local cipher restrictions in Node or OpenSSL.
    for (const suffix of ['AES128-SHA', 'AES256-SHA', 'AES128-SHA256', ...(kind === 'ECDSA' ? ['AES128-CCM8'] : [])]) {
      const rejected = spawnSync('openssl', ['s_client', '-connect', `127.0.0.1:${port}`, '-servername', 'whisky.example.org', '-tls1_2', '-cipher', `${prefix}${suffix}:@SECLEVEL=0`, '-CAfile', cert, '-verify_return_error', '-brief'], {input: '', encoding: 'utf8', timeout: 5000});
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, /alert handshake failure/i);
    }
    for (const version of ['TLSv1', 'TLSv1.1']) {
      await assert.rejects(exchange({...options, minVersion: version, maxVersion: version, ciphers: 'DEFAULT:@SECLEVEL=0'}));
    }
    assert.equal((await exchange({...options, minVersion: 'TLSv1.3'})).protocol, 'TLSv1.3');
    for (const [target, host, status] of [
      ['/', 'whisky.example.org', 200],
      ['/', 'WHISKY.EXAMPLE.ORG', 200],
      ['/', 'whisky.example.org:8443', 200],
      ['/', 'whisky.example.org:443', 421],
      ['/', 'whisky.example.org.', 421],
      ['/', 'localhost', 421],
      ['/', '127.0.0.1', 421],
      ['/', '[::1]', 421],
      ['/', 'app:3543', 421],
      ['/', 'other.example.org', 421],
      ['/', null, 400],
      ['https://other.example.org/', 'whisky.example.org', 421],
      ['https://whisky.example.org/', 'other.example.org', 421],
      ['https://whisky.example.org/', 'whisky.example.org', 200],
    ]) {
      const before = hosts.length;
      const result = await exchange(options, `GET ${target} HTTP/1.1\r\n${host === null ? '' : `Host: ${host}\r\n`}X-Forwarded-Host: whisky.example.org\r\nConnection: close\r\n\r\n`);
      assert.equal(Number(result.match(/^HTTP\/1\.1 (\d+)/)?.[1]), status, result);
      assert.deepEqual(hosts.slice(before), status === 200 ? [host] : []);
    }
    // Reload with a different trust anchor: a request must no longer reach
    // the upstream. Restoring the anchor and reloading recovers normal access.
    const wrongCert = path.join(x.dir, 'wrong.pem');
    const wrongKey = path.join(x.dir, 'wrong-key.pem');
    const wrong = spawnSync('openssl', ['req', '-x509', ...args, '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', wrongKey, '-out', wrongCert], {encoding: 'utf8'});
    assert.equal(wrong.status, 0, wrong.stderr);
    for (const [anchor, expected] of [[wrongCert, 502], [cert, 200]]) {
      // NGINX 1.27.4+ inherits SSL objects on reload when the file inode
      // and modification time are unchanged. Publish a new inode atomically,
      // even within the same timestamp tick (as with certificate renewal).
      const previous = fs.statSync(trust);
      const replacement = `${trust}.next`;
      fs.copyFileSync(anchor, replacement, fs.constants.COPYFILE_EXCL);
      fs.utimesSync(replacement, previous.atime, previous.mtime);
      fs.renameSync(replacement, trust);
      assert.notEqual(fs.statSync(trust).ino, previous.ino);
      for (const command of [['-t'], ['-s', 'reload']]) {
        const reload = spawnSync(x.nginx, command, {cwd: x.dir, env, encoding: 'utf8'});
        assert.equal(reload.status, 0, reload.stderr);
      }
      const until = Date.now() + 5000;
      for (;;) {
        const before = hosts.length;
        const result = await exchange(options, 'GET / HTTP/1.1\r\nHost: whisky.example.org\r\nConnection: close\r\n\r\n');
        if (Number(result.match(/^HTTP\/1\.1 (\d+)/)?.[1]) === expected) {
          assert.deepEqual(hosts.slice(before), expected === 200 ? ['whisky.example.org'] : []);
          break;
        }
        assert.ok(Date.now() < until, `${result}\n${diagnostics}`);
        await delay(50);
      }
    }
  });
}
