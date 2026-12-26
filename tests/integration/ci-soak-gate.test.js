import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Exercise the actual required-status shell script rather than a copied gate.
test('required CI status blocks missing or unsuccessful release-candidate soak', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/check.yml'), 'utf8');
  const job = workflow.split('  test:\n')[1]?.split('  windows-persistence:\n')[0] || '';
  const block = job.split('        run: |\n')[1]?.split('\n      - uses: actions/checkout@')[0] || '';
  assert.ok(block.includes('test "$SOAK_RESULT" = success'));
  const command = block.split('\n').map(line => line.slice(10)).join('\n');
  const defaults = {
    SCOPE_RESULT: 'success', VERSION_ONLY: 'false', CHECKS_RESULT: 'success',
    BROWSERS_RESULT: 'success', WINDOWS_RESULT: 'success', SOAK_RESULT: 'skipped',
    RELEASE_PR: 'false',
  };
  for (const [label, overrides, allowed] of [
    ['release success', {RELEASE_PR: 'true', SOAK_RESULT: 'success'}, true],
    ['release failure', {RELEASE_PR: 'true', SOAK_RESULT: 'failure'}, false],
    ['release cancelled', {RELEASE_PR: 'true', SOAK_RESULT: 'cancelled'}, false],
    ['release skipped', {RELEASE_PR: 'true', SOAK_RESULT: 'skipped'}, false],
    ['feature skips soak', {}, true],
    ['feature runs soak unexpectedly', {SOAK_RESULT: 'success'}, false],
    ['browser check fails', {BROWSERS_RESULT: 'failure'}, false],
    ['release scope fails', {SCOPE_RESULT: 'failure'}, false],
    ['release scope unknown', {VERSION_ONLY: ''}, false],
    ['verified metadata-only release', {
      VERSION_ONLY: 'true', CHECKS_RESULT: 'skipped', BROWSERS_RESULT: 'skipped',
      WINDOWS_RESULT: 'skipped', SOAK_RESULT: 'skipped',
    }, true],
    ['metadata-only release has unexpected soak', {
      VERSION_ONLY: 'true', CHECKS_RESULT: 'skipped', BROWSERS_RESULT: 'skipped',
      WINDOWS_RESULT: 'skipped', SOAK_RESULT: 'success',
    }, false],
    ['metadata-only release has unexpected regular checks', {
      VERSION_ONLY: 'true', CHECKS_RESULT: 'success', BROWSERS_RESULT: 'skipped',
      WINDOWS_RESULT: 'skipped', SOAK_RESULT: 'skipped',
    }, false],
  ]) {
    const result = spawnSync('bash', ['-c', command], {
      encoding: 'utf8', env: {...process.env, ...defaults, ...overrides},
    });
    assert.equal(result.status === 0, allowed, `${label}: ${result.stderr}`);
  }
});
