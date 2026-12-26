/**
 * Declarative deployment contracts, not tests of application source spelling.
 * GitHub Actions and Docker image publishing run in their actual CI
 * environments;
 * this checker prevents unsafe release-config changes before those workflows
 * run.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/**
 * Throws a descriptive deployment-contract failure if the asserted condition is false.
 *
 * @param {*} value Value to process.
 * @param {*} message Message to display or use for diagnostics.
 */
const check = (value, message) => {
  if (!value) throw new Error(`Deployment contract: ${message}`);
};

/**
 * Fails the deployment contract if a required literal is absent.
 * @param {string} text Configuration text.
 * @param {string} snippet Required literal substring.
 * @param {string} message Diagnostic identifying the contract.
 * @return {void} Returns normally only when the literal is present.
 */
const requireText = (text, snippet, message) => check(text.includes(snippet), message);

/**
 * Fails the deployment contract if a forbidden literal is present.
 * @param {string} text Configuration text.
 * @param {string} snippet Forbidden literal substring.
 * @param {string} message Diagnostic identifying the contract.
 * @return {void} Returns normally only when the literal is absent.
 */
const noText = (text, snippet, message) => check(!text.includes(snippet), message);

/**
 * Validates deployment configuration for check deployment config.
 *
 * @param {Function=} read Reads a repository-relative configuration file as UTF-8 text.
 * @return {!Object} Deployment configuration verification summary.
 */
export function verifyDeploymentConfiguration(read = name =>
  fs.readFileSync(path.join(ROOT, name), 'utf8')) {
  const compose = read('docker-compose.yml');
  const docker = read('docker/app.Dockerfile');
  const checkWorkflow = read('.github/workflows/check.yml');
  const developChecks = read('.github/workflows/develop-checks.yml');
  const release = read('.github/workflows/release.yml');
  const recover = read('.github/workflows/recover-release.yml');
  const visual = read('.github/workflows/visual-regression.yml');
  const browserImage = read('.github/workflows/playwright-image.yml');
  const releaseScope = read('.github/workflows/release-check-scope.yml');
  const quality = read('.github/workflows/quality.yml');
  const gate = release.split('  prepare:')[0];
  const ignored = read('.dockerignore') + '\n' + read('.gitignore');
  const dependabot = read('.github/dependabot.yml');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));

  // Keep the declared minimum, Node API types and all CI runtimes on the same major.
  const nodeMajor = pkg.engines?.node?.match(/^>=(\d+)$/)?.[1];
  check(nodeMajor && lock.packages?.['']?.engines?.node === pkg.engines.node, 'Node engine minimum must match the lockfile');
  const nodeTypes = pkg.devDependencies?.['@types/node'];
  check(nodeTypes?.split('.')[0] === nodeMajor && lock.packages?.['']?.devDependencies?.['@types/node'] === nodeTypes &&
    lock.packages?.['node_modules/@types/node']?.version === nodeTypes, 'Node API types must match the supported runtime major and lockfile');
  for (const workflow of [checkWorkflow, developChecks, release, recover, visual, browserImage, releaseScope, quality]) {
    const runtimes = [...workflow.matchAll(/^\s*node-version:\s*(\d+)\s*$/gm)];
    check(runtimes.length && runtimes.every(match => match[1] === nodeMajor), 'GitHub Actions Node versions must match the supported runtime major');
  }
  requireText(docker, `FROM node:${nodeMajor}-bookworm-slim`, 'Docker Node runtime must match the supported major');

  // These are contracts on externally consumed configuration (not assertions
  // that a particular JavaScript module uses a particular method or variable).
  requireText(compose, 'services:\n  app:', 'one combined application service must exist');
  check(
    !/^  (?:backup-worker|api|web):/m.test(compose),
    'do not split the app into separate uncoordinated services'
  );
  requireText(compose, "'${HTTPS_PUBLIC_PORT:-3543}:3543'", 'default HTTPS port 3543 must remain configurable');
  requireText(compose, "'${LE_HTTPS_PUBLIC_PORT:-443}:8443'", 'optional public TLS port must be configurable');
  requireText(compose, 'profiles: [letsencrypt]', 'optional TLS must require explicit activation');
  const nginx = read('deploy/nginx-letsencrypt.conf');
  const proxy = compose.split('  letsencrypt-proxy:')[1];
  check(proxy, 'optional TLS proxy must exist');
  const tls12Ciphers = [
    'ECDHE-ECDSA-AES128-GCM-SHA256',
    'ECDHE-RSA-AES128-GCM-SHA256',
    'ECDHE-ECDSA-AES256-GCM-SHA384',
    'ECDHE-RSA-AES256-GCM-SHA384',
    'ECDHE-ECDSA-CHACHA20-POLY1305',
    'ECDHE-RSA-CHACHA20-POLY1305',
  ].join(':');
  check(/^\s*ssl_protocols TLSv1\.2 TLSv1\.3;$/m.test(nginx), 'public TLS must allow only TLS 1.2 and 1.3');
  check(nginx.match(/^\s*ssl_ciphers ([^;]+);$/m)?.[1] === tls12Ciphers, 'TLS 1.2 must allow only ECDHE AEAD ciphers for RSA and ECDSA');
  requireText(nginx, 'ssl_session_tickets off;', 'public TLS must keep session tickets disabled');
  requireText(nginx, 'map_hash_bucket_size 1024;', 'proxy host map must support full-length DNS names');
  requireText(nginx, 'map "$host|$http_host" $wcm_proxy_host_allowed {\n    default 0;', 'proxy host validation must fail closed on both host values');
  requireText(nginx, '"${LE_DOMAIN}|${LE_DOMAIN}" 1;', 'proxy must accept its configured domain');
  requireText(nginx, '"${LE_DOMAIN}|${LE_DOMAIN}:${LE_HTTPS_PUBLIC_PORT}" 1;', 'proxy must accept only its configured published port');
  requireText(nginx, 'if ($wcm_proxy_host_allowed = 0) {\n        return 421;', 'proxy must reject unapproved hosts before forwarding');
  requireText(nginx, 'proxy_set_header Host $http_host;', 'proxy must preserve original Host for application validation');
  requireText(proxy, 'LE_DOMAIN: ${LE_DOMAIN:-}', 'proxy domain must be optional outside the letsencrypt profile');
  requireText(proxy, 'LE_HTTPS_PUBLIC_PORT: ${LE_HTTPS_PUBLIC_PORT:-443}', 'proxy must validate its configured published port');
  requireText(proxy, 'entrypoint: [ /bin/sh, /etc/nginx/wcm-entrypoint.sh ]', 'proxy must validate and render its configuration before startup');
  requireText(proxy, './deploy/nginx-letsencrypt.conf:/etc/nginx/wcm-letsencrypt.conf.template:ro', 'proxy template must be mounted read-only');
  requireText(proxy, './deploy/nginx-letsencrypt-entrypoint.sh:/etc/nginx/wcm-entrypoint.sh:ro', 'proxy entrypoint must be mounted read-only');
  requireText(proxy, '/etc/nginx/conf.d:rw,nosuid,nodev,size=1m,uid=${LE_PROXY_UID:-1000},gid=${LE_PROXY_GID:-1000},mode=0700', 'generated proxy configuration must stay in a private bounded tmpfs');
  requireText(nginx, 'proxy_http_version 1.1;', 'public proxy must stream chunked uploads to the upstream');
  requireText(nginx, 'proxy_request_buffering off;', 'public proxy must not spool large uploads into the bounded tmpfs');
  requireText(nginx, 'proxy_ssl_verify on', 'public proxy must verify the internal HTTPS certificate');
  requireText(nginx, 'proxy_ssl_name localhost', 'public proxy must verify the internal localhost identity');
  noText(compose, "'3100:3100'", 'plaintext port must not be published');
  requireText(compose, "HTTP_ENABLED: 'false'", 'plaintext HTTP must be disabled');
  requireText(compose, "HTTPS_ENABLED: 'true'", 'HTTPS must be enabled');
  requireText(compose, 'APP_INTERNAL_URL: https://127.0.0.1:3543', 'backup worker must use HTTPS loopback');
  requireText(compose, 'read_only: true', 'container root filesystem must remain read-only');
  for (const destination of ['/srv/whisky', '/backup-control',
    '/backup-targets', '/config/rclone'])
    check(compose.includes(`:${destination}`), `durable volume missing: ${destination}`);
  for (const secret of ['backup-admin-token', 'backup-worker-token',
    'restic-password'])
    check(compose.includes(`/run/secrets/${secret}:ro`), `read-only secret missing: ${secret}`);
  for (const ignoredPath of [
    'certs',
    'data',
    'images',
    'documents',
    'backups',
    'deploy/secrets',
    'deploy/backup-control',
    'deploy/rclone',
  ])
    check(ignored.includes(ignoredPath), `local private data must be ignored: ${ignoredPath}`);

  requireText(docker, 'npm ci --omit=dev', 'production dependencies must be locked');
  requireText(docker, '--cache /tmp/wcm-npm-cache', 'npm build cache must remain isolated');
  requireText(docker, '&& rm -rf /tmp/wcm-npm-cache', 'npm build cache and logs must be removed');
  requireText(docker, 'restic rclone openssh-client', 'backup tools must be installed in the same container');
  requireText(
    docker,
    'node scripts/prepare-cutout-assets.js',
    'AI assets must be prepared as part of the image build'
  );
  requireText(docker, 'EXPOSE 3543', 'production image must expose HTTPS');
  noText(docker, 'EXPOSE 3100', 'production image must not expose the old HTTP port');
  check(!/COPY\s+\.\s+\./.test(docker), 'do not copy private working-tree files into the image');

  // Protected public main requires GitHub PR merges. No direct workflow push.
  requireText(checkWorkflow, '  test:', 'required GitHub status job must exist');
  requireText(checkWorkflow, 'workflow_call:', 'direct develop checks must reuse the PR test suite');
  requireText(checkWorkflow, 'pull_request:\n    branches: [develop, main]', 'both PR target branches require full checks');
  noText(checkWorkflow, '  push:', 'the required PR check must not also start on push');
  requireText(developChecks, 'push:\n    branches: [develop]', 'direct develop pushes must still be checked');
  requireText(developChecks, 'pull-requests: read', 'develop checks must be able to inspect open PRs');
  requireText(developChecks, 'node scripts/release-automation.js validate --range "$PUSH_BEFORE..HEAD"', 'directly pushed commit messages must still be validated');
  requireText(developChecks, 'node scripts/release-automation.js validate --range "HEAD^..HEAD"', 'direct push validation must retain its fallback range');
  requireText(developChecks, 'if: needs.scope.outputs.full == \'true\'', 'only the separate push suite may be skipped');
  requireText(developChecks, 'uses: ./.github/workflows/check.yml', 'develop pushes without PR coverage must run the shared suite');
  for (const workflow of [checkWorkflow, release, visual]) {
    requireText(workflow, 'uses: ./.github/workflows/playwright-image.yml', 'browser jobs must resolve the shared Playwright image');
    requireText(workflow, 'image: ${{ needs.playwright-image.outputs.image }}', 'browser jobs must use the exact resolved image');
    noText(workflow, 'playwright-core install', 'CI must reuse browsers and system dependencies from the image');
  }
  requireText(browserImage, 'workflow_call:', 'image resolution must be shared by browser workflows');
  requireText(browserImage, 'node scripts/playwright-image.js', 'image resolution must use the lockfile resolver');
  requireText(checkWorkflow, 'engine: [chromium, webkit, firefox]', 'PR CI must cover Chromium, WebKit and targeted Firefox tests');
  const browsers = checkWorkflow.split('  browser-tests:\n')[1]?.split('  release-soak:\n')[0] || '';
  requireText(browsers, 'image: ${{ needs.playwright-image.outputs.image }}', 'browser jobs must use the exact resolved image');
  requireText(checkWorkflow, 'node --test tests/browser/performance-startup.test.js', 'PR CI must execute WebKit performance contracts');
  requireText(checkWorkflow, 'run: npm run test:browser\n', 'PR CI must execute the full Chromium suite');
  requireText(checkWorkflow, 'run: npm run test:browser:webkit\n', 'PR CI must execute functional WebKit scenarios');
  requireText(checkWorkflow, 'run: node --test tests/browser/photo-viewer-zoom.test.js', 'PR CI must execute the Firefox photo zoom regression tests');
  const requiredStatus = checkWorkflow.split('  test:\n')[1]?.split('  windows-persistence:')[0] || '';
  requireText(requiredStatus, 'needs: [release-scope, checks, browser-tests, windows-persistence, release-soak]', 'required status must depend on the verified scope, general, browser, Windows and release soak checks');
  requireText(requiredStatus, 'test "$SCOPE_RESULT" = success', 'required status must fail on an unsuccessful release scope');
  requireText(requiredStatus, 'test "$VERSION_ONLY" = false', 'regular checks require a known non-release scope');
  requireText(requiredStatus, 'test "$CHECKS_RESULT" = skipped\n            test "$BROWSERS_RESULT" = skipped\n            test "$WINDOWS_RESULT" = skipped', 'only the verified release scope may omit the regular suite');
  requireText(requiredStatus, 'WINDOWS_RESULT: ${{ needs.windows-persistence.result }}', 'required status must consume the actual Windows job result');
  const soak = checkWorkflow.split('  release-soak:\n')[1]?.split('  test:\n')[0] || '';
  requireText(soak, 'needs: [release-scope, playwright-image]', 'release soak must wait for verified scope and exact browser image');
  requireText(soak, "needs.release-scope.outputs.version_only == 'false'", 'release metadata PRs must not rerun soak');
  for (const condition of ["github.event_name == 'pull_request'", "github.base_ref == 'main'",
    "github.head_ref == 'develop'", 'github.event.pull_request.head.repo.full_name == github.repository']) {
    requireText(soak, condition, `release soak must be restricted to ${condition}`);
    requireText(requiredStatus, condition, `required test status must identify ${condition}`);
  }
  requireText(soak, 'run: npm run test:soak', 'release candidate must run the full soak suite');
  requireText(quality, "- name: Long-running browser and server scenario\n        if: ${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}\n        run: npm run test:soak", 'periodic quality suite must retain its scheduled and manual soak job');
  requireText(soak, 'image: ${{ needs.playwright-image.outputs.image }}', 'release soak must reuse the resolved browser image');
  requireText(soak, 'node-version: 26', 'release soak must use the supported Node version');
  requireText(soak, 'run: npm ci', 'release soak must use locked dependencies');
  requireText(requiredStatus, 'SOAK_RESULT: ${{ needs.release-soak.result }}', 'required status must consume the actual soak result');
  requireText(requiredStatus, 'test "$SOAK_RESULT" = skipped', 'verified release metadata must skip the soak suite');
  requireText(requiredStatus, 'if [ "$RELEASE_PR" = true ]; then\n              test "$SOAK_RESULT" = success', 'required status must fail closed on release candidate soak failures');
  requireText(requiredStatus, 'else\n              test "$SOAK_RESULT" = skipped', 'non-release PRs must not start soak');
  requireText(requiredStatus, 'if: always()', 'required status must run even when dependencies fail or are skipped');
  requireText(requiredStatus, 'test "$CHECKS_RESULT" = success\n            test "$BROWSERS_RESULT" = success\n            test "$WINDOWS_RESULT" = success', 'required status must fail closed');
  requireText(release, 'needs: [gate, release-browser]', 'release preparation must require the successful browser suite');
  requireText(visual, 'side: [base, head]', 'visual capture must include both exact comparison sides');
  requireText(visual, 'max-parallel: 2', 'visual captures must be allowed to run concurrently');
  requireText(visual, 'needs: capture', 'visual comparison must wait for both capture jobs');
  requireText(visual, 'name: visual-captures-${{ matrix.side }}', 'visual capture artifacts must be isolated by side');
  requireText(visual, 'path: ${{ runner.temp }}/visual/${{ matrix.side }}/', 'visual capture artifacts must contain the selected side');
  for (const side of ['base', 'head']) {
    requireText(visual, `name: visual-captures-${side}\n          path: \${{ runner.temp }}/visual/${side}/`, `visual comparison must download the ${side} capture set separately`);
  }
  requireText(visual, 'needs: [release-scope, compare, release-report]\n    if: always()', 'visual status must run even when the comparison cannot start');
  requireText(visual, 'test "$SCOPE_RESULT" = success', 'visual status must fail on an unsuccessful release scope');
  requireText(visual, 'test "$VERSION_ONLY" = false', 'regular visual comparison requires a known non-release scope');
  requireText(visual, 'test "$COMPARISON_RESULT" = success && test "$RELEASE_RESULT" = skipped', 'regular visual status must fail closed');
  requireText(visual, 'test "$COMPARISON_RESULT" = skipped && test "$RELEASE_RESULT" = success', 'verified release still requires an explicit approval artifact');
  for (const workflow of [checkWorkflow, visual, quality]) {
    requireText(workflow, 'uses: ./.github/workflows/release-check-scope.yml', 'all PR suites must use the shared release verification');
    requireText(workflow, "needs: release-scope\n    if: needs.release-scope.outputs.version_only == 'false'", 'regular browser jobs may omit work only after release verification');
  }
  requireText(releaseScope, 'github.event.pull_request.head.repo.full_name == github.repository', 'version exemption must be restricted to the same repository');
  requireText(releaseScope, 'git checkout --detach "$PR_BASE_SHA"', 'release scope must execute the trusted base verifier');
  requireText(releaseScope, 'node scripts/verify-version-pr.js', 'release scope must verify the tagged snapshot');
  requireText(releaseScope, 'node scripts/release-version.js check', 'release scope must check the versioned metadata');
  requireText(developChecks, 'node scripts/verify-version-pr.js --develop-sync', 'develop synchronization must prove the exact release before skipping checks');
  for (const command of [
    'npm run check',
    'npm test',
    'npm run test:browser',
    'release-automation.js plan --json',
    'release-automation.js validate --range',
  ])
    requireText(checkWorkflow, command, `PR CI must execute ${command}`);
  requireText(
    checkWorkflow,
    'if [ "$PR_SOURCE" = develop ]; then',
    'develop release PR must be distinguished from version PR'
  );
  requireText(
    checkWorkflow,
    'node scripts/verify-version-pr.js',
    'version PR must prove its exact immutable tagged snapshot'
  );
  requireText(release, 'Verify the merged develop pull request',
    'release must independently verify approved develop-to-main PR');
  requireText(release, '/commits/${MERGE_SHA}/pulls',
    'release must query the PR associated with its exact merge commit');
  requireText(gate, 'node scripts/verify-merged-pr.js',
    'release must check exact PR origin and merge SHA with the API payload');
  requireText(gate, 'pull-requests: read', 'release must request permission to query private merged PRs');
  requireText(release, 'release-automation.js snapshot --output',
    'release must create versioned tagged snapshots automatically');
  requireText(release, 'branches: [main]', 'release must be triggered by main');
  requireText(release, 'git checkout --detach "$tag"', 'package must use tagged snapshot');
  requireText(
    read('scripts/sync-release-branches.js'),
    'export function prepareSyncPR',
    'release must prepare a trusted version PR for protected main'
  );
  requireText(release, 'node scripts/merge-version-pr.js', 'release must create the GitHub version PR');
  check(
    /gh\(\s*['"]pr['"]\s*,\s*['"]merge['"]/.test(read('scripts/merge-version-pr.js')),
    'only the version PR may be merged through the GitHub API'
  );
  requireText(recover, 'workflow_dispatch:', 'failed draft releases must have an explicit, safe recovery path');
  requireText(recover, 'node scripts/merge-version-pr.js', 'recovery must use the same protected-main PR path');
  requireText(release, 'sync-release-branches.js finish --tag',
    'develop must be synchronized only after version PR merge');
  requireText(release, "needs.gate.outputs.kind == 'release'", 'version PR merges must never retrigger publication');
  noText(release, 'git push --atomic', 'protected main must not be pushed directly');
  check((dependabot.match(/target-branch: "develop"/g) || []).length === 2,
    'both npm and GitHub Actions version updates must target develop');
  requireText(checkWorkflow, '"$PR_SOURCE_REPO" = "$GITHUB_REPOSITORY"', 'PR source must be same repository');

  for (const command of [
    'npm run test:browser',
    'git archive',
    'verify-release-files.js',
    'node scripts/offline-bundle.js seal',
    'npm_config_offline=true',
    'docker image save --platform "$platform"',
    'docker load',
    'docker/build-push-action@v7',
    'platforms: linux/arm64,linux/amd64',
    'file: docker/app.Dockerfile',
    'needs: [prepare, package, docker, docker-offline]',
    'gh release create',
    'gh release upload',
    'gh release edit',
    '--draft',
    '--draft=false',
    'docker buildx imagetools create',
    'docker pull --platform',
    'docker run --rm --platform',
    '--entrypoint node',
    '--check /app/docker/entrypoint.js',
    'restic version',
    'rclone version',
    'ssh -V',
  ])
    requireText(release, command, `release pipeline must include ${command}`);
  const offlineJob = release.split('  docker-offline:\n')[1]?.split('  publish:')[0] || '';
  requireText(offlineJob, '--network none', 'offline Docker archive validation must run without network');
  const dockerJob = release.split('  docker:\n')[1]?.split('  docker-offline:')[0] || '';
  requireText(dockerJob, 'node scripts/docker-image-report.js', 'release must report per-platform compressed image sizes');
  requireText(dockerJob, 'DIGEST: ${{ steps.build.outputs.digest }}', 'size reporting must use the exact built image digest');
  noText(release, 'docker/backup-worker.Dockerfile', 'only the unified image is published');
  check(!/branches: \[main, master\]/.test(release), 'release must not accept an unprotected master branch');
  check(!fs.existsSync(path.join(ROOT, '.github/workflows/docker-publish.yml')),
    'obsolete parallel Docker publisher must not exist');
  const uploads = [...release.matchAll(/^\s*run: gh release upload (.*)$/gm)].map(hit => hit[1]);
  check(uploads.length === 2, 'both release assets must be explicitly uploaded');
  check(
    uploads.every(command => command.includes('--repo "$GITHUB_REPOSITORY"')),
    'release asset uploads must specify the repository'
  );
  requireText(read('.dockerignore'), '.offline', 'offline cache must not enter regular Docker builds');
  requireText(read('.gitignore'), '.offline/', 'offline cache must not enter source commits');

  const pinned = pkg.devDependencies?.['playwright-core'];
  check(/^\d+\.\d+\.\d+$/.test(pinned || ''), 'Playwright must have a pinned version');
  check(lock.packages?.['']?.devDependencies?.['playwright-core'] === pinned,
    'lockfile must match the pinned Playwright dependency');
  check(lock.packages?.['node_modules/playwright-core']?.version === pinned,
    'lockfile must contain that exact Playwright version');
  return {
    service: 'app', statusJob: 'test', browserCheck: true, offlineCheck: true,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyDeploymentConfiguration();
  console.log('Deployment contracts: Docker, HTTPS, backup, offline release and GitHub CI OK.');
}
