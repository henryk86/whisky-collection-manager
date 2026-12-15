import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {readEnvironmentFile} from '../../shared/environment-file.js';
import {localTlsStatus} from '../../scripts/start.js';

test('native environment parser supports comments, multiline, CRLF and duplicate keys', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-env-'));
  const file = path.join(root, '.env');
  try {
    assert.deepEqual(readEnvironmentFile(file), {});
    fs.writeFileSync(file, 'export HTTPS_ENABLED=false\r\nA="a#b" # comment\r\nB="first\nsecond"\r\nC=old\r\nC=new\r\n');
    // Native parseEnv may return a null-prototype object; compare all own entries.
    assert.deepEqual({...readEnvironmentFile(file)}, {HTTPS_ENABLED: 'false', A: 'a#b', B: 'first\nsecond', C: 'new'});
    assert.equal(localTlsStatus(root, {}), 'disabled');
    assert.equal(localTlsStatus(root, {HTTPS_ENABLED: ''}), 'configured');
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});

test('server and launcher agree on process precedence and native .env values', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-env-config-'));
  try {
    fs.writeFileSync(path.join(root, '.env'), 'PORT=4100\nPORT=4200\nWCM_TEST_EMPTY=file-value\nHTTP_ENABLED=true\nHTTPS_ENABLED=false\nALLOWED_HOSTS=" LocalHost, EXAMPLE.local, [::1] "\nCERT_DNS_NAMES=EXAMPLE.local,cert.local\nCERT_IP_ADDRESSES=192.0.2.1\n');
    const env = {...process.env};
    for (const key of ['PORT', 'HTTP_ENABLED', 'HTTPS_ENABLED', 'ALLOWED_HOSTS', 'CERT_DNS_NAMES', 'CERT_IP_ADDRESSES']) delete env[key];
    const url = new URL('../../server/config.js', import.meta.url).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `const c = await import(${JSON.stringify(url)}); console.log(JSON.stringify({port:c.PORT, hosts:[...c.ALLOWED_HOSTS], sources:c.ALLOWED_HOST_SOURCES, empty:process.env.WCM_TEST_EMPTY}));`], {cwd: root, env: {...env, PORT: '4300', WCM_TEST_EMPTY: ''}, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(result.stdout);
    assert.equal(config.port, 4300);
    assert.equal(config.empty, '');
    assert.deepEqual(config.hosts, ['localhost', '127.0.0.1', '::1', 'example.local', 'cert.local', '192.0.2.1']);
    assert.deepEqual(config.sources.CERT_DNS_NAMES, ['example.local', 'cert.local']);
    assert.deepEqual(config.sources.ALLOWED_HOSTS, ['localhost', 'example.local', '::1']);
    assert.equal(localTlsStatus(root, env), 'disabled');
  } finally {fs.rmSync(root, {recursive: true, force: true});}
});
