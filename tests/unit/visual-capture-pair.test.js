import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {capturePair, scenarioApplies} from '../../scripts/visual-capture-pair.js';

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

test('intentional new and removed scenarios retain explicit comparison sides', () => {
  assert.equal(scenarioApplies(undefined, true), true);
  assert.equal(scenarioApplies(undefined, false), true);
  assert.equal(scenarioApplies('base', true), true);
  assert.equal(scenarioApplies('base', false), false);
  assert.equal(scenarioApplies('head', true), false);
  assert.equal(scenarioApplies('head', false), true);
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
