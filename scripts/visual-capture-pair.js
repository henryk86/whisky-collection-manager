/** Run the same visual harness against two isolated application checkouts. */
import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, copyFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

/**
 * Reads the declarative scenario catalog from the actual application checkout.
 * A missing or malformed module is a blocking error, not an empty base.
 * @param {string} root Target application checkout.
 * @return {Promise<!Array<!Object>>} Catalog exported by that revision.
 */
export async function loadCheckoutScenarios(root) {
  const location = pathToFileURL(path.resolve(root, 'scripts/visual-scenarios.js'));
  const {scenarios} = await import(location.href);
  if (!Array.isArray(scenarios)) throw new Error('Missing visual scenario catalog: ' + location.href);
  return scenarios;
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
 * Captures one original application with the candidate's capture harness.
 * The child process runs from the selected target checkout so its server,
 * dependencies and static files remain those of that revision. The head job
 * does not need a base checkout. Each side publishes its own capture set.
 * @param {string} base Base application checkout path.
 * @param {string} candidate Merge candidate application checkout and harness.
 * @param {string} output Directory receiving the selected capture set.
 * @param {'base'|'head'} side Application revision to capture.
 * @throws {Error} If the side is invalid, the capture fails or the checkout paths are identical.
 */
export function captureSide(base, candidate, output, side) {
  if (side !== 'base' && side !== 'head') throw new Error(`Unknown visual capture side: ${side}`);
  const baseRoot = path.resolve(base);
  const candidateRoot = path.resolve(candidate);
  if (baseRoot === candidateRoot) throw new Error('Visual comparison requires separate checkouts.');
  const root = side === 'base' ? baseRoot : candidateRoot;
  const harness = path.join(candidateRoot, 'scripts/designsystem-visual.js');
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

/**
 * Captures both revisions sequentially for local paired comparisons. CI uses
 * captureSide in two independent jobs with the same candidate harness.
 * @param {string} base Base application checkout.
 * @param {string} candidate Merge candidate application checkout and harness.
 * @param {string} output Directory receiving base and head capture sets.
 * @throws {Error} If either capture process fails.
 */
export function capturePair(base, candidate, output) {
  captureSide(base, candidate, output, 'base');
  captureSide(base, candidate, output, 'head');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, candidate, output, side, ...extra] = process.argv.slice(2);
  if (!base || !candidate || !output || extra.length || (side !== undefined && side !== 'base' && side !== 'head')) {
    throw new Error('Usage: visual-capture-pair.js BASE CANDIDATE OUTPUT [base|head]');
  }
  if (side === 'base') captureSide(base, candidate, output, 'base');
  else if (side === 'head') captureSide(base, candidate, output, 'head');
  else capturePair(base, candidate, output);
}
