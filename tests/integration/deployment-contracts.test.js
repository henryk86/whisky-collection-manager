import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyDeploymentConfiguration}
  from '../../scripts/check-deployment-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/**
 * Reads load data from the local filesystem.
 *
 * @param {*} name Environment variable or setting name.
 * @return {*} Combined text from the input values.
 */
const load = name => fs.readFileSync(path.join(ROOT, name), 'utf8');

/** Verify that dangerous configuration mutations fail the checker. The checker
 * itself runs from `npm run check` in every PR; no source-line regex assertion
 * is made about the application implementation. */
test(
  'configuration validation accepts the deployed HTTPS, CI and offline contract',
  () => {
    assert.deepEqual(verifyDeploymentConfiguration(load), {
      service: 'app', statusJob: 'test', browserCheck: true, offlineCheck: true,
    });
  }
);

for (const [description, file, search, replacement] of [
  [
    'rejects a minimum Node version that disagrees with the lockfile',
    'package.json',
    '"node": ">=26"',
    '"node": ">=22"',
  ],
  [
    'rejects Node type definitions for a different runtime major',
    'package.json',
    '"@types/node": "26.',
    '"@types/node": "24.',
  ],
  [
    'rejects CI runtime major drift',
    '.github/workflows/check.yml',
    'node-version: 26',
    'node-version: 24',
  ],
  [
    'rejects Docker runtime major drift',
    'docker/app.Dockerfile',
    'FROM node:26-bookworm-slim',
    'FROM node:24-bookworm-slim',
  ],
  [
    'rejects buffering uploads in the public TLS proxy',
    'deploy/nginx-letsencrypt.conf',
    'proxy_request_buffering off;',
    'proxy_request_buffering on;',
  ],
  [
    'rejects HTTP/1.0 upstream buffering of chunked uploads',
    'deploy/nginx-letsencrypt.conf',
    'proxy_http_version 1.1;',
    'proxy_http_version 1.0;',
  ],
  [
    'rejects allowing legacy TLS versions',
    'deploy/nginx-letsencrypt.conf',
    'ssl_protocols TLSv1.2 TLSv1.3;',
    'ssl_protocols TLSv1.1 TLSv1.2 TLSv1.3;',
  ],
  [
    'rejects broadening the TLS 1.2 cipher list',
    'deploy/nginx-letsencrypt.conf',
    'ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:',
    'ssl_ciphers HIGH:ECDHE-ECDSA-AES128-GCM-SHA256:',
  ],
  [
    'rejects a permissive proxy host map',
    'deploy/nginx-letsencrypt.conf',
    '$wcm_proxy_host_allowed {\n    default 0;',
    '$wcm_proxy_host_allowed {\n    default 1;',
  ],
  [
    'rejects validating only one host value',
    'deploy/nginx-letsencrypt.conf',
    'map "$host|$http_host"',
    'map $http_host',
  ],
  [
    'rejects removing the proxy host rejection',
    'deploy/nginx-letsencrypt.conf',
    'return 421;',
    'return 200;',
  ],
  [
    'rejects replacing the original Host with a trusted name',
    'deploy/nginx-letsencrypt.conf',
    'proxy_set_header Host $http_host;',
    'proxy_set_header Host ${LE_DOMAIN};',
  ],
  [
    'rejects bypassing the proxy startup validation',
    'docker-compose.yml',
    'entrypoint: [ /bin/sh, /etc/nginx/wcm-entrypoint.sh ]',
    'entrypoint: [ nginx ]',
  ],
  [
    'rejects requiring a domain for installations without the optional proxy',
    'docker-compose.yml',
    'LE_DOMAIN: ${LE_DOMAIN:-}',
    'LE_DOMAIN: ${LE_DOMAIN:?Required}',
  ],
  [
    'rejects generating proxy configuration in an unbounded writable directory',
    'docker-compose.yml',
    '/etc/nginx/conf.d:rw,nosuid,nodev,size=1m,',
    '/etc/nginx/conf.d:rw,nosuid,nodev,',
  ],
  [
    'rejects publishing plaintext HTTP',
    'docker-compose.yml',
    "HTTP_ENABLED: 'false'",
    "HTTP_ENABLED: 'true'",
  ],
  [
    'rejects missing persistent data volume',
    'docker-compose.yml',
    ':/srv/whisky',
    ':/tmp/whisky',
  ],
  [
    'rejects an extra backup container',
    'docker-compose.yml',
    '  app:\n',
    '  app:\n  backup-worker:\n',
  ],
  [
    'rejects a second full-suite push trigger in the required PR workflow',
    '.github/workflows/check.yml',
    '  workflow_call:',
    '  push:\n    branches: [develop]\n  workflow_call:',
  ],
  [
    'rejects removing direct develop push coverage',
    '.github/workflows/develop-checks.yml',
    'uses: ./.github/workflows/check.yml',
    'uses: ./.github/workflows/other.yml',
  ],
  [
    'rejects removing conventional commit validation for direct pushes',
    '.github/workflows/develop-checks.yml',
    'node scripts/release-automation.js validate --range',
    'node scripts/release-automation.js bypass --range',
  ],
  [
    'rejects a missing browser suite in PR checks',
    '.github/workflows/check.yml',
    'run: npm run test:browser\n',
    'run: npm run test:skipped\n',
  ],
  [
    'rejects removing functional WebKit coverage',
    '.github/workflows/check.yml',
    'run: npm run test:browser:webkit\n',
    'run: npm run test:skipped\n',
  ],
  [
    'rejects using a fixed image instead of the resolved Playwright image',
    '.github/workflows/check.yml',
    'image: ${{ needs.playwright-image.outputs.image }}',
    'image: mcr.microsoft.com/playwright:v1.65.1-noble',
  ],
  [
    'rejects removing WebKit coverage',
    '.github/workflows/check.yml',
    'engine: [chromium, webkit, firefox]',
    'engine: [chromium, firefox]',
  ],
  [
    'rejects removing Firefox coverage for photo zoom',
    '.github/workflows/check.yml',
    'run: node --test tests/browser/photo-viewer-zoom.test.js',
    'run: node --test tests/browser/skipped.test.js',
  ],
  [
    'rejects a required status that can skip failed dependencies',
    '.github/workflows/check.yml',
    '  test:\n    needs: [release-scope, checks, browser-tests, windows-persistence, release-soak]\n    if: always()',
    '  test:\n    needs: [release-scope, checks, browser-tests, windows-persistence, release-soak]\n    if: success()',
  ],
  [
    'rejects losing the release candidate soak prerequisite',
    '.github/workflows/check.yml',
    'needs: [release-scope, checks, browser-tests, windows-persistence, release-soak]',
    'needs: [release-scope, checks, browser-tests, windows-persistence]',
  ],
  [
    'rejects removing the actual release soak invocation',
    '.github/workflows/check.yml',
    'run: npm run test:soak',
    'run: npm run test:a11y',
  ],
  [
    'rejects releasing with a skipped soak job',
    '.github/workflows/check.yml',
    'test "$SOAK_RESULT" = success',
    'test "$SOAK_RESULT" = skipped',
  ],
  [
    'rejects allowing release soak for feature pull requests',
    '.github/workflows/check.yml',
    "github.head_ref == 'develop'",
    "github.head_ref == 'feature'",
  ],
  [
    'rejects ignoring the soak result in the required job',
    '.github/workflows/check.yml',
    'SOAK_RESULT: ${{ needs.release-soak.result }}',
    'SOAK_RESULT: success',
  ],
  [
    'rejects omitting the original scheduled and manual soak',
    '.github/workflows/quality.yml',
    "if: ${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    'if: ${{ !cancelled() }}',
  ],
  [
    'rejects release preparation without browser verification',
    '.github/workflows/release.yml',
    'needs: [gate, release-browser]',
    'needs: gate',
  ],
  [
    'rejects omitting the base capture matrix job',
    '.github/workflows/visual-regression.yml',
    'side: [base, head]',
    'side: [head]',
  ],
  [
    'rejects serial visual capture matrix execution',
    '.github/workflows/visual-regression.yml',
    'max-parallel: 2',
    'max-parallel: 1',
  ],
  [
    'rejects a visual comparison that does not depend on both capture jobs',
    '.github/workflows/visual-regression.yml',
    'needs: capture',
    'needs: playwright-image',
  ],
  [
    'rejects sharing the capture artifact name between both sides',
    '.github/workflows/visual-regression.yml',
    'name: visual-captures-${{ matrix.side }}',
    'name: visual-captures',
  ],
  [
    'rejects downloading base captures into the head comparison directory',
    '.github/workflows/visual-regression.yml',
    'name: visual-captures-base\n          path: ${{ runner.temp }}/visual/base/',
    'name: visual-captures-base\n          path: ${{ runner.temp }}/visual/head/',
  ],
  [
    'rejects a visual status that can skip failed image resolution',
    '.github/workflows/visual-regression.yml',
    'needs: [release-scope, compare, release-report]\n    if: always()',
    'needs: [release-scope, compare, release-report]\n    if: success()',
  ],
  [
    'rejects required checks ignoring a failed release scope',
    '.github/workflows/check.yml',
    'test "$SCOPE_RESULT" = success',
    'true',
  ],
  [
    'rejects visual exemption without a successful approval artifact',
    '.github/workflows/visual-regression.yml',
    'test "$COMPARISON_RESULT" = skipped && test "$RELEASE_RESULT" = success',
    'true',
  ],
  [
    'rejects allowing version exemptions from forks',
    '.github/workflows/release-check-scope.yml',
    'github.event.pull_request.head.repo.full_name == github.repository',
    'true',
  ],
  [
    'rejects using untrusted candidate code for the release scope',
    '.github/workflows/release-check-scope.yml',
    'git checkout --detach "$PR_BASE_SHA"',
    'git checkout --detach "$PR_MERGE_SHA"',
  ],
  [
    'rejects unverified develop synchronization exemptions',
    '.github/workflows/develop-checks.yml',
    'node scripts/verify-version-pr.js --develop-sync',
    'true',
  ],
  [
    'rejects missing offline isolation in release',
    '.github/workflows/release.yml',
    'docker run --rm --network none --platform "$platform" --entrypoint /bin/sh "$image"',
    'docker run --rm --network host --platform "$platform" --entrypoint /bin/sh "$image"',
  ],
  [
    'rejects removing isolated npm cache cleanup',
    'docker/app.Dockerfile',
    '&& rm -rf /tmp/wcm-npm-cache',
    '&& true',
  ],
  [
    'rejects mutable references in image size reporting',
    '.github/workflows/release.yml',
    'DIGEST: ${{ steps.build.outputs.digest }}',
    'DIGEST: latest',
  ],
  [
    'rejects unscoped GitHub upload commands',
    '.github/workflows/release.yml',
    'run: gh release upload "$TAG" dist/*.zip dist/*.sha256 --clobber --repo "$GITHUB_REPOSITORY"',
    'run: gh release upload "$TAG" dist/*.zip dist/*.sha256 --clobber',
  ],
  [
    'rejects removing protected-main release PR preparation',
    'scripts/sync-release-branches.js',
    'export function prepareSyncPR',
    'export function disabledSyncPR',
  ],
  [
    'rejects removing develop sync after GitHub merge',
    '.github/workflows/release.yml',
    'sync-release-branches.js finish --tag',
    'sync-release-branches.js skip --tag',
  ],
  [
    'rejects Dependabot targeting main',
    '.github/dependabot.yml',
    'target-branch: "develop"',
    'target-branch: "main"',
  ],
  [
    'rejects missing merged-PR API release gate',
    '.github/workflows/release.yml',
    'node scripts/verify-merged-pr.js',
    'node scripts/skip-merged-pr-verification.js',
  ],
  [
    'rejects missing permission to inspect private PRs',
    '.github/workflows/release.yml',
    'pull-requests: read',
    'pull-requests: none',
  ],
  [
    'rejects production builds that omit AI asset preparation',
    'docker/app.Dockerfile',
    'node scripts/prepare-cutout-assets.js',
    'node scripts/no-cutout-assets.js',
  ],
]) {
  test(`configuration validation ${description}`, () => {
    const original = load(file);
    assert.ok(original.includes(search), `test fixture prerequisite: ${description}`);
    assert.throws(
      () => verifyDeploymentConfiguration(name => name === file ? original.replace(search, replacement) : load(name)),
      /Deployment contract:/
    );
  });
}


test('Playwright image resolver follows dependency updates and rejects mismatched locks', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-playwright-image-'));
  try {
    const pkg = JSON.parse(load('package.json'));
    const lock = JSON.parse(load('package-lock.json'));
    const script = path.join(ROOT, 'scripts/playwright-image.js');
    const original = pkg.devDependencies['playwright-core'];
    const updated = original.replace(/\d+$/, patch => String(Number(patch) + 1));
    for (const version of [original, updated]) {
      pkg.devDependencies['playwright-core'] = version;
      lock.packages[''].devDependencies['playwright-core'] = version;
      lock.packages['node_modules/playwright-core'].version = version;
      fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(pkg));
      fs.writeFileSync(path.join(directory, 'package-lock.json'), JSON.stringify(lock));
      const result = spawnSync(process.execPath, [script], {cwd: directory, encoding: 'utf8'});
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), `mcr.microsoft.com/playwright:v${version}-noble`);
    }
    lock.packages['node_modules/playwright-core'].version = original;
    fs.writeFileSync(path.join(directory, 'package-lock.json'), JSON.stringify(lock));
    const stale = spawnSync(process.execPath, [script], {cwd: directory, encoding: 'utf8'});
    assert.notEqual(stale.status, 0);
    assert.equal(stale.stdout, '');
  } finally {
    fs.rmSync(directory, {recursive: true, force: true});
  }
});
