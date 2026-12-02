/** Run the same visual harness against two isolated application checkouts. */
import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, copyFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Selects shared scenarios and explicitly side-specific transitional scenarios.
 * Local captures use the head scenario set.
 * @param {'base'|'head'|undefined} side Optional scenario scope.
 * @param {boolean} comparisonBase Whether the target is the PR base.
 * @return {boolean} Whether to run the scenario.
 */
export function scenarioApplies(side, comparisonBase) {
  return side === undefined || side === (comparisonBase ? 'base' : 'head');
}

/**
 * Detects whether the target checkout implements account role changes. The
 * deliberately invalid request targets a nonexistent fixture account and must
 * never mutate data. Only the exact dispatcher error proves an absent API;
 * authorization, network and unexpected server errors remain blocking.
 * @param {string} base Target test server URL.
 * @param {string} adminCookie Authenticated fixture administrator cookie.
 * @param {typeof fetch=} request HTTP request function.
 * @return {Promise<boolean>} Whether the role-change endpoint exists.
 * @throws {Error} If the probe fails or returns an unexpected response.
 */
export async function supportsAuthRoleChange(base, adminCookie, request = fetch) {
  const response = await request(new URL('/api/auth/users/visual-capability-probe/role', base), {
    method: 'PATCH', headers: {'Content-Type': 'application/json', Cookie: adminCookie},
    body: '{}', signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (response.status === 404 && result?.errorCode === 'api.errors.apiEndpointNotFound') return false;
  if (response.status === 400 && result?.errorCode === 'api.errors.invalidUserRole') return true;
  throw new Error(`Unexpected visual auth role probe response: HTTP ${response.status} (${result?.errorCode ?? 'missing error code'})`);
}

/**
 * Captures the original applications with the candidate's capture harness.
 * The child process runs from each target checkout so that its server,
 * dependencies and static files remain those of the target revision.
 * @param {string} base Base application checkout.
 * @param {string} candidate Merge candidate application checkout and harness.
 * @param {string} output Directory receiving base and head capture sets.
 * @throws {Error} If a capture process fails or the checkouts are identical.
 */
export function capturePair(base, candidate, output) {
  const baseRoot = path.resolve(base);
  const candidateRoot = path.resolve(candidate);
  if (baseRoot === candidateRoot) throw new Error('Visual comparison requires separate checkouts.');
  const harness = path.join(candidateRoot, 'scripts/designsystem-visual.js');
  for (const [side, root] of [['base', baseRoot], ['head', candidateRoot]]) {
    const args = [harness, '--capture'];
    if (side === 'base') args.push('--comparison-base');
    const result = spawnSync(process.execPath, args, {cwd: root, stdio: 'inherit'});
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Visual ${side} capture failed (${result.status ?? result.signal}).`);
    const artifacts = path.join(root, 'test-artifacts/designsystem-visual');
    const destination = path.resolve(output, side);
    mkdirSync(destination, {recursive: true});
    cpSync(path.join(artifacts, 'captures'), destination, {recursive: true});
    copyFileSync(path.join(artifacts, 'report.json'), path.join(destination, 'report.json'));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, candidate, output] = process.argv.slice(2);
  if (!base || !candidate || !output) throw new Error('Usage: visual-capture-pair.js BASE CANDIDATE OUTPUT');
  capturePair(base, candidate, output);
}
