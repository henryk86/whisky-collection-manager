import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {capturePair, captureSide, loadCheckoutScenarios} from '../../scripts/visual-capture-pair.js';

test('both application checkouts use the candidate harness without replacing the base', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-capture-pair-'));
  try {
    const base = path.join(directory, 'base');
    const candidate = path.join(directory, 'candidate');
    const output = path.join(directory, 'output');
    for (const root of [base, candidate]) {
      mkdirSync(path.join(root, 'scripts'), {recursive: true});
      writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
      writeFileSync(path.join(root, 'revision'), path.basename(root));
    }
    const oldHarness = 'throw new Error("The old harness must not run");';
    const baseScript = path.join(base, 'scripts/designsystem-visual.js');
    writeFileSync(baseScript, oldHarness);
    writeFileSync(path.join(candidate, 'scripts/designsystem-visual.js'), `
      import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
      import assert from 'node:assert/strict';
      const revision = readFileSync('revision', 'utf8');
      assert.ok(process.argv.includes('--capture'));
      assert.equal(process.argv.includes('--comparison-base'), revision === 'base');
      const artifacts = 'test-artifacts/designsystem-visual';
      mkdirSync(artifacts + '/captures', {recursive: true});
      writeFileSync(artifacts + '/captures/example.json', revision);
      writeFileSync(artifacts + '/report.json', 'shared harness');
    `);
    capturePair(base, candidate, output);
    assert.equal(readFileSync(path.join(output, 'base/example.json'), 'utf8'), 'base');
    assert.equal(readFileSync(path.join(output, 'head/example.json'), 'utf8'), 'candidate');
    for (const side of ['base', 'head']) {
      assert.equal(readFileSync(path.join(output, side, 'report.json'), 'utf8'), 'shared harness');
    }
    assert.equal(readFileSync(baseScript, 'utf8'), oldHarness);
    assert.throws(() => capturePair(base, base, output), /separate checkouts/);
    writeFileSync(path.join(candidate, 'scripts/designsystem-visual.js'), 'process.exit(1);');
    const failedOutput = path.join(directory, 'failed');
    assert.throws(() => capturePair(base, candidate, failedOutput), /base capture failed/);
    assert.equal(existsSync(failedOutput), false);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

test('independent capture jobs publish only their own side using the candidate harness', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-capture-side-'));
  try {
    const base = path.join(directory, 'base');
    const candidate = path.join(directory, 'candidate');
    const baseOutput = path.join(directory, 'base-job');
    const headOutput = path.join(directory, 'head-job');
    const cli = fileURLToPath(new URL('../../scripts/visual-capture-pair.js', import.meta.url));
    for (const root of [base, candidate]) {
      mkdirSync(path.join(root, 'scripts'), {recursive: true});
      writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
      writeFileSync(path.join(root, 'revision'), path.basename(root));
    }
    writeFileSync(path.join(base, 'scripts/designsystem-visual.js'), 'throw new Error("Do not use the base harness");');
    const harness = path.join(candidate, 'scripts/designsystem-visual.js');
    writeFileSync(harness, `
      import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
      import assert from 'node:assert/strict';
      const revision = readFileSync('revision', 'utf8');
      assert.ok(process.argv.includes('--capture'));
      assert.equal(process.argv.includes('--comparison-base'), revision === 'base');
      const artifacts = 'test-artifacts/designsystem-visual';
      mkdirSync(artifacts + '/captures', {recursive: true});
      writeFileSync(artifacts + '/captures/example.png', revision);
      writeFileSync(artifacts + '/captures/example.json', JSON.stringify({svgEvidence: [], revision}));
      writeFileSync(artifacts + '/report.json', JSON.stringify({revision, failed: 0}));
    `);
    const baseResult = spawnSync(process.execPath, [cli, base, candidate, baseOutput, 'base'], {encoding: 'utf8'});
    assert.equal(baseResult.status, 0, baseResult.stderr);
    assert.equal(readFileSync(path.join(baseOutput, 'base/example.png'), 'utf8'), 'base');
    assert.deepEqual(JSON.parse(readFileSync(path.join(baseOutput, 'base/example.json'), 'utf8')), {svgEvidence: [], revision: 'base'});
    assert.deepEqual(JSON.parse(readFileSync(path.join(baseOutput, 'base/report.json'), 'utf8')), {revision: 'base', failed: 0});
    assert.equal(existsSync(path.join(baseOutput, 'head')), false);
    assert.equal(existsSync(path.join(candidate, 'test-artifacts')), false);

    // The head job has no baseline checkout, and must not try to use it.
    rmSync(base, {recursive: true, force: true});
    const headResult = spawnSync(process.execPath, [cli, base, candidate, headOutput, 'head'], {encoding: 'utf8'});
    assert.equal(headResult.status, 0, headResult.stderr);
    assert.equal(readFileSync(path.join(headOutput, 'head/example.png'), 'utf8'), 'candidate');
    assert.deepEqual(JSON.parse(readFileSync(path.join(headOutput, 'head/example.json'), 'utf8')), {svgEvidence: [], revision: 'candidate'});
    assert.deepEqual(JSON.parse(readFileSync(path.join(headOutput, 'head/report.json'), 'utf8')), {revision: 'candidate', failed: 0});
    assert.equal(existsSync(path.join(headOutput, 'base')), false);
    assert.equal(existsSync(base), false);
    assert.equal(readFileSync(path.join(baseOutput, 'base/example.png'), 'utf8'), 'base');

    const failedOutput = path.join(directory, 'failed-job');
    assert.throws(() => captureSide(base, candidate, failedOutput, 'other'), /Unknown visual capture side/);
    assert.throws(() => captureSide(candidate, candidate, failedOutput, 'head'), /separate checkouts/);
    const invalid = spawnSync(process.execPath, [cli, base, candidate, failedOutput, 'other'], {encoding: 'utf8'});
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /Usage:/);
    writeFileSync(harness, 'process.exit(1);');
    assert.throws(() => captureSide(base, candidate, failedOutput, 'head'), /head capture failed/);
    assert.equal(existsSync(failedOutput), false);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

test('catalog loading reads each real checkout independently and rejects missing exports', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'wcm-visual-catalog-'));
  try {
    for (const name of ['base', 'head', 'invalid']) {
      const root = path.join(directory, name);
      mkdirSync(path.join(root, 'scripts'), {recursive: true});
      writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
      writeFileSync(path.join(root, 'scripts/visual-scenarios.js'), name === 'invalid' ? 'export const invalid = [];' :
        `export const scenarios = [{name: '${name}-state', route: '/', ready: '.ready'}];`);
    }
    assert.equal((await loadCheckoutScenarios(path.join(directory, 'base')))[0].name, 'base-state');
    assert.equal((await loadCheckoutScenarios(path.join(directory, 'head')))[0].name, 'head-state');
    await assert.rejects(loadCheckoutScenarios(path.join(directory, 'invalid')), /Missing visual scenario catalog/);
    await assert.rejects(loadCheckoutScenarios(path.join(directory, 'missing')), /Cannot find module/);
  } finally {rmSync(directory, {recursive: true, force: true});}
});

test('role capability probe accepts only the explicit endpoint absence or invalid role response', async () => {
  const {supportsAuthRoleChange} = await import('../../scripts/visual-capture-pair.js');
  const base = 'http://127.0.0.1:12345';
  const cookie = 'wcm_session=fixture';
  const response = (status, errorCode) => async (url, options) => {
    assert.equal(url.href, `${base}/api/auth/users/visual-capability-probe/role`);
    assert.equal(options.method, 'PATCH');
    assert.equal(options.headers.Cookie, cookie);
    assert.equal(options.body, '{}');
    return Response.json({errorCode}, {status});
  };
  assert.equal(await supportsAuthRoleChange(base, cookie, response(404, 'api.errors.apiEndpointNotFound')), false);
  assert.equal(await supportsAuthRoleChange(base, cookie, response(400, 'api.errors.invalidUserRole')), true);
  for (const [status, code] of [[401, 'api.errors.loginRequired'], [403, 'api.errors.forbidden'], [404, 'api.errors.userNotFound'], [500, 'api.errors.internal'], [200, undefined], [400, 'api.errors.invalidJson']]) {
    await assert.rejects(supportsAuthRoleChange(base, cookie, response(status, code)), /Unexpected visual auth role probe response/);
  }
  await assert.rejects(supportsAuthRoleChange(base, cookie, async () => {throw new Error('network failure');}), /network failure/);
});
