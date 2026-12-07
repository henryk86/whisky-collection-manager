import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';

// Exercise the real verifier against Git objects, not simulated diff output.
function fixture(t, mutate = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcm-version-scope-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();

  const write = (file, content) => fs.writeFileSync(path.join(root, file), content);

  const json = (file, value) => write(file, JSON.stringify(value, null, 2) + '\n');

  const metadata = version => {
    json('package.json', {type: 'module', version, scripts: {test: 'node --test'}});
    json('package-lock.json', {version, packages: {'': {version}, 'node_modules/example': {version: '1.0.0'}}});
    write('README.md', `# Whisky Collection Manager v${version}\n\nDeutsch\n`);
    write('README.en.md', `# Whisky Collection Manager v${version}\n\nEnglish\n`);
  };

  const commit = message => {
    git('add', '-A');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'Release Test');
  git('config', 'user.email', 'release@example.invalid');
  git('config', 'core.autocrlf', 'false');
  metadata('1.0.0');
  fs.mkdirSync(path.join(root, 'scripts'));
  for (const file of ['verify-version-pr.js', 'sync-release-branches.js', 'release-version.js', 'release-manifest.js'])
    fs.copyFileSync(new URL(`../../scripts/${file}`, import.meta.url), path.join(root, 'scripts', file));
  write('app.js', 'export const value = 1;\n');
  commit('chore: initial fixture');
  git('checkout', '-b', 'develop');
  write('app.js', 'export const value = 2;\n');
  const before = commit('fix: change app');
  git('checkout', 'main');
  git('merge', '--no-ff', 'develop', '-m', 'Merge approved develop PR');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '--detach', base);
  metadata('1.0.1');
  mutate({root, git, write, json});
  const head = commit('WCM Release Snapshot v1.0.1');
  git('tag', 'v1.0.1', head);
  git('checkout', 'main');
  git('merge', '--no-ff', head, '-m', 'chore(release): synchronize v1.0.1');
  const merge = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', merge);
  const run = (overrides = {}, args = []) => spawnSync(process.execPath, ['scripts/verify-version-pr.js', ...args], {
    cwd: root, encoding: 'utf8', env: {...process.env, GITHUB_REPOSITORY: 'owner/repo',
      PR_SOURCE: 'release/version-v1.0.1', PR_HEAD_SHA: head, PR_BASE_SHA: base,
      PR_MERGE_SHA: merge, PR_AUTHOR: 'owner', PUSH_BEFORE: before, GITHUB_SHA: merge, ...overrides},
  });
  return {git, write, commit, run, before, base, head, merge};
}

function succeeds(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Trusted v1\.0\.1/);
}

function rejects(result, message) {
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, message);
}

test('exact tagged release and direct develop sync are eligible', t => {
  const {run} = fixture(t);
  succeeds(run());
  succeeds(run({PR_AUTHOR: 'github-actions[bot]'}));
  succeeds(run({}, ['--develop-sync']));
});

test('branch prefix, title or owner alone never establish an exemption', t => {
  const {run, before, base} = fixture(t);
  rejects(run({PR_SOURCE: 'develop'}), /release bot/);
  rejects(run({PR_AUTHOR: 'contributor'}), /release bot/);
  rejects(run({PR_HEAD_SHA: base}), /immutable tagged snapshot/);
  rejects(run({PR_BASE_SHA: before}), /approved versioned release snapshot/);
  rejects(run({PR_MERGE_SHA: base}), /exact tagged release tree/);
  rejects(run({PUSH_BEFORE: base}, ['--develop-sync']), /approved release parent/);
  rejects(run({GITHUB_SHA: base}, ['--develop-sync']), /protected main/);
});

test('an extra change to application files disqualifies even a tagged release', t => {
  const {run} = fixture(t, ({write}) => write('app.js', 'export const value = 3;\n'));
  rejects(run(), /unexpected file or mode change/);
  rejects(run({}, ['--develop-sync']), /unexpected file or mode change/);
});

test('package scripts and dependency changes cannot hide in allowed metadata files', t => {
  const {run} = fixture(t, ({json}) => json('package.json', {type: 'module', version: '1.0.1', scripts: {test: 'true'}}));
  rejects(run(), /npm configuration or dependencies/);
});

test('changed dependency resolution in lockfile is not a version-only update', t => {
  const {run} = fixture(t, ({json}) => json('package-lock.json', {version: '1.0.1', packages: {'': {version: '1.0.1'}, 'node_modules/example': {version: '2.0.0'}}}));
  rejects(run(), /npm configuration or dependencies/);
});

test('a release README may change its title version but not its body', t => {
  const {run} = fixture(t, ({write}) => write('README.md', '# Whisky Collection Manager v1.0.1\n\nOther text\n'));
  rejects(run(), /Unexpected release README change/);
});

test('a candidate with the same parents but another tree is rejected', t => {
  const {run, git, base, head} = fixture(t);
  const otherTree = git('rev-parse', `${base}^{tree}`);
  const wrongMerge = git('commit-tree', otherTree, '-p', base, '-p', head, '-m', 'Incorrect merge');
  rejects(run({PR_MERGE_SHA: wrongMerge}), /exact tagged release tree/);
});

test('a diverged develop push is never treated as an already tested release', t => {
  const {run, git, write, commit} = fixture(t);
  git('checkout', 'develop');
  write('app.js', 'export const value = 4;\n');
  const diverged = commit('fix: further development');
  rejects(run({PUSH_BEFORE: diverged}, ['--develop-sync']), /approved release parent/);
});
