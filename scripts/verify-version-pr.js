#!/usr/bin/env node
/**
 * Check that a main-targeted version PR is exactly the tagged, metadata-only
 * release. Also recognize the direct synchronization of that release to develop.
 */
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {releaseRefs, RELEASE_METADATA} from './sync-release-branches.js';
import {compareVersions, updateReadmeTitle} from './release-version.js';
/**
 * Runs Git to inspect the proposed version change.
 * @param {...string} args Git arguments.
 * @return {string} Trimmed standard output.
 */
const git = (...args) => execFileSync('git', args, {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024}).trim();

/**
 * Reads a tracked file without normalizing its content.
 * @param {string} revision Verified commit SHA.
 * @param {string} file Repository-relative path.
 * @return {string} File content at the specified revision.
 */
const contentAt = (revision, file) => execFileSync('git', ['show', `${revision}:${file}`], {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
});

/**
 * Rejects non-metadata changes, mode changes and changes to npm configuration
 * other than the release version, including dependency changes in the lockfile.
 * @param {string} base Old commit SHA.
 * @param {string} head Versioned commit SHA.
 * @return {string[]} Changed metadata paths.
 */
export function verifyReleaseDelta(base, head) {
  if (!/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{40}$/.test(head))
    throw new Error('Invalid release delta revisions');
  const entries = git('diff', '--raw', '--no-renames', '-z', base, head).split('\0');
  if (entries.pop() !== '' || entries.length % 2 !== 0) throw new Error('Invalid Git diff');
  const changed = [];
  for (let i = 0; i < entries.length; i += 2) {
    const file = entries[i + 1];
    if (!RELEASE_METADATA.includes(file) || !/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M$/.test(entries[i]))
      throw new Error(`Version PR contains unexpected file or mode change: ${file}`);
    changed.push(file);
  }
  if (!changed.length) throw new Error('Release delta is empty');
  const previous = JSON.parse(contentAt(base, 'package.json'));
  const next = JSON.parse(contentAt(head, 'package.json'));
  const previousLock = JSON.parse(contentAt(base, 'package-lock.json'));
  const nextLock = JSON.parse(contentAt(head, 'package-lock.json'));
  const oldVersion = previous.version, version = next.version;
  if (compareVersions(version, oldVersion) <= 0 || previousLock.version !== oldVersion ||
    previousLock.packages?.['']?.version !== oldVersion || nextLock.version !== version ||
    nextLock.packages?.['']?.version !== version)
    throw new Error('Release versions do not advance consistently');
  previous.version = version;
  previousLock.version = version;
  previousLock.packages[''].version = version;
  if (!isDeepStrictEqual(previous, next) || !isDeepStrictEqual(previousLock, nextLock))
    throw new Error('Release changes npm configuration or dependencies');
  for (const file of ['README.md', 'README.en.md']) {
    if (updateReadmeTitle(contentAt(base, file), version) !== contentAt(head, file))
      throw new Error(`Unexpected release README change: ${file}`);
  }
  return changed;
}

/**
 * Ensures a PR merge commit contains exactly the immutable snapshot tree.
 * @param {string} candidate Actual GitHub merge candidate SHA.
 * @param {string} base Approved main merge SHA.
 * @param {string} snapshot Tagged release SHA.
 */
function verifyCandidate(candidate, base, snapshot) {
  if (!/^[a-f0-9]{40}$/.test(candidate) ||
    git('rev-list', '--parents', '-n', '1', candidate) !== `${candidate} ${base} ${snapshot}` ||
    git('rev-parse', `${candidate}^{tree}`) !== git('rev-parse', `${snapshot}^{tree}`))
    throw new Error('Merge candidate is not the exact tagged release tree');
}

/**
 * Validates the author, immutable tag, approved merge parent and metadata delta.
 * @param {!Object} options Version PR branch, head, base, author and optional merge candidate SHA.
 * @return {!Object} Verified version tag and changed paths in the version pull request.
 */
export function verifyVersionPR({branch, head, base, author, merge}) {
  const match = /^release\/version-(v\d+\.\d+\.\d+)$/.exec(branch || '');
  if (!match || typeof author !== 'string' || !['github-actions[bot]', process.env.GITHUB_REPOSITORY?.split('/')[0]].includes(author))
    throw new Error('Only the release bot or repository owner may open version PRs');
  const tag = match[1], {snapshot} = releaseRefs({tag, merge: base});
  if (head !== snapshot) throw new Error('Version PR head must be the immutable tagged snapshot');
  const changed = verifyReleaseDelta(base, snapshot);
  if (merge !== undefined) verifyCandidate(merge, base, snapshot);
  return {tag, changed};
}

/**
 * Recognizes only the direct fast-forward from the released develop parent to
 * protected main's version merge. Diverged or combined pushes are not exempt.
 * @param {!Object} options Exact before and head SHAs of the develop push.
 * @return {!Object} Verified tag and metadata changes.
 */
export function verifyDevelopSync({before, head}) {
  if (!/^[a-f0-9]{40}$/.test(before) || !/^[a-f0-9]{40}$/.test(head) ||
    head !== git('rev-parse', 'refs/remotes/origin/main'))
    throw new Error('Develop push is not the protected main version merge');
  const parents = git('rev-list', '--parents', '-n', '1', head).split(/\s+/).slice(1);
  if (parents.length !== 2) throw new Error('Develop sync must be a version PR merge');
  const tag = `v${JSON.parse(contentAt(head, 'package.json')).version}`;
  const {snapshot, developAtMerge} = releaseRefs({tag, merge: parents[0]});
  if (before !== developAtMerge) throw new Error('Develop push is not from the approved release parent');
  verifyCandidate(head, parents[0], snapshot);
  verifyReleaseDelta(parents[0], snapshot);
  const changed = verifyReleaseDelta(before, head);
  return {tag, changed};
}

if (process.argv[1]?.endsWith('verify-version-pr.js')) {
  try {
    const result = process.argv.includes('--develop-sync') ? verifyDevelopSync({
      before: process.env.PUSH_BEFORE, head: process.env.GITHUB_SHA,
    }) : verifyVersionPR({
      branch: process.env.PR_SOURCE, head: process.env.PR_HEAD_SHA,
      base: process.env.PR_BASE_SHA, author: process.env.PR_AUTHOR,
      merge: process.env.PR_MERGE_SHA,
    });
    console.log(`Trusted ${result.tag} release metadata: ${result.changed.join(', ')}`);
  } catch (e) {console.error(e.message); process.exitCode = 1;}
}
