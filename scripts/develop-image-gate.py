"""Select only successful checks of the exact develop tree for preview publishing."""

import io
import json
import os
import re
import subprocess
import zipfile
import zlib
from pathlib import Path

SHA = re.compile(r'[0-9a-f]{40}\Z')
WORKFLOWS = {'push': ('develop-checks.yml',),
             'pull_request': ('check.yml', 'quality.yml')}


def api(path, binary=False):
    result = subprocess.check_output(['gh', 'api', f'repos/{os.environ["GITHUB_REPOSITORY"]}/{path}'])
    return result if binary else json.loads(result)


class EvidenceError(ValueError):
    """A check artifact violates the expected archive or identity contract."""


def evidence(raw):
    if len(raw) > 16384:
        raise EvidenceError('Oversized check evidence')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        files = archive.infolist()
        if len(files) != 1 or files[0].filename != 'checked-tree.json' or files[0].file_size > 4096:
            raise EvidenceError('Invalid check evidence archive')
        data = json.loads(archive.read(files[0]))
    if not isinstance(data, dict):
        raise EvidenceError('Invalid check evidence identity')
    invalid = [k for k in ('head', 'commit', 'tree')
               if not isinstance(data.get(k), str) or not SHA.fullmatch(data[k])]
    if invalid:
        raise EvidenceError('Invalid check evidence identity: ' + ', '.join(invalid))
    return data


def eligible(run, repository, event, head, merge):
    return (run.get('event') == event and run.get('head_branch') == 'develop' and
            (run.get('head_repository') or {}).get('full_name', '').lower() == repository.lower() and
            run.get('head_sha') in ({head} if event == 'push' else {head, merge}))


def latest(runs, repository, event, head, merge):
    matches = [r for r in runs if eligible(r, repository, event, head, merge)]
    return max(matches, key=lambda r: (r['id'], r['run_attempt']), default=None)


def matches(data, head, tree, event, pr, kind):
    return (data['head'] == head and data['tree'] == tree and data.get('event') == event and
            data.get('pr') == pr and data.get('kind') == kind and
            (event != 'push' or data['commit'] == head))


def checked(run, head, tree, event, pr, kind):
    if not run or run['status'] != 'completed' or run['conclusion'] != 'success':
        return False
    name = f"develop-{kind}-{run['run_attempt']}"
    artifacts = api(f"actions/runs/{run['id']}/artifacts?per_page=100")['artifacts']
    found = [a for a in artifacts if a['name'] == name and not a['expired']]
    if len(found) != 1:
        return False
    raw = api(f"actions/artifacts/{found[0]['id']}/zip", binary=True)
    try:
        data = evidence(raw)
    except (ValueError, zipfile.BadZipFile, RuntimeError, EOFError, zlib.error) as error:
        # Invalid evidence is not a successful check. Do not reuse an older run
        # or allow an unverified commit; leave the preview unchanged instead.
        detail = str(error) if isinstance(error, EvidenceError) else 'Invalid check evidence ZIP/JSON'
        print(f"::warning::Rejecting invalid {kind} evidence for run {run['id']} "
              f"attempt {run['run_attempt']} (artifact {found[0]['id']}): {detail}")
        return False
    if not matches(data, head, tree, event, pr, kind):
        return False
    commit = api(f"git/commits/{data['commit']}")
    return (commit['tree']['sha'] == tree and
            (event == 'push' or any(p['sha'] == head for p in commit['parents'])))


def select(repository, head, tree, pr, merge):
    def run_for(filename, event):
        # The REST API normally reports the PR head, not its synthetic merge SHA.
        runs = []
        for sha in {head, merge} - {None} if event == 'pull_request' else {head}:
            runs += api(f'actions/workflows/{filename}/runs?branch=develop&event={event}&head_sha={sha}&per_page=100')['workflow_runs']
        return latest(runs, repository, event, head, merge)

    push = run_for(WORKFLOWS['push'][0], 'push')
    if (checked(push, head, tree, 'push', None, 'checks') and
            checked(push, head, tree, 'push', None, 'quality')):
        return 'push'
    if pr is not None:
        checks, quality = (run_for(f, 'pull_request') for f in WORKFLOWS['pull_request'])
        if (checked(checks, head, tree, 'pull_request', pr, 'checks') and
                checked(quality, head, tree, 'pull_request', pr, 'quality')):
            return 'pull_request'
    return None


def main():
    repository = os.environ['GITHUB_REPOSITORY']
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    head = api('git/ref/heads/develop')['object']['sha']
    source = event.get('workflow_run')
    if source and (source.get('head_branch') != 'develop' or
                   (source.get('head_repository') or {}).get('full_name', '').lower() != repository.lower()):
        print('Ignoring workflow from a different branch or repository')
        return
    tree = api(f'git/commits/{head}')['tree']['sha']
    prs = api('pulls?state=open&base=main&head=' + repository.split('/')[0] + ':develop&per_page=100')
    candidates = [p for p in prs if p['head']['sha'] == head and
                  (p['head'].get('repo') or {}).get('full_name', '').lower() == repository.lower()]
    pr = candidates[0] if len(candidates) == 1 else None
    if source and source.get('head_sha') not in {head, pr['merge_commit_sha'] if pr else None}:
        print('Ignoring checks for an obsolete revision')
        return
    mode = select(repository, head, tree, pr['number'] if pr else None,
                  pr['merge_commit_sha'] if pr else None)
    if not mode:
        print('No complete successful check set for the current develop tree; retaining preview')
        return
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
        output.write(f'sha={head}\nmode={mode}\n')
    print(f'Approved develop {head} ({mode}, tree {tree})')


if __name__ == '__main__':
    main()
