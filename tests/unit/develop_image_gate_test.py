import importlib.util
import io
import json
from pathlib import Path
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout
import zipfile

spec = importlib.util.spec_from_file_location('develop_gate', Path(__file__).resolve().parents[2] / 'scripts/develop-image-gate.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
HEAD, MERGE, TREE, OTHER = (c * 40 for c in 'abcd')
REPO = 'owner/wcm'
WRITER = Path(__file__).resolve().parents[2] / 'scripts/write-develop-evidence.sh'


def run(event='pull_request', status='completed', conclusion='success', **overrides):
    return dict(id=1, run_attempt=1, head_branch='develop', head_sha=HEAD,
                head_repository={'full_name': REPO}, event=event, status=status,
                conclusion=conclusion) | overrides


def artifact(**overrides):
    data = dict(head=HEAD, commit=MERGE, tree=TREE, event='pull_request', pr=118, kind='checks') | overrides
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        archive.writestr('checked-tree.json', json.dumps(data))
    return out.getvalue()


class DevelopGateTests(unittest.TestCase):
    def test_select_latest_even_when_failed_or_running(self):
        newest = run(id=3, status='in_progress', conclusion=None)
        self.assertEqual(gate.latest([run(), newest], REPO, 'pull_request', HEAD, MERGE), newest)
        self.assertFalse(gate.checked(newest, HEAD, TREE, 'pull_request', 118, 'checks'))

    def test_fork_other_branch_and_stale_commit_excluded(self):
        for candidate in [run(head_repository={'full_name': 'fork/wcm'}), run(head_branch='other'), run(head_sha=OTHER)]:
            self.assertFalse(gate.eligible(candidate, REPO, 'pull_request', HEAD, MERGE))

    def test_exact_tree_and_pr_required(self):
        self.assertTrue(gate.matches(gate.evidence(artifact()), HEAD, TREE, 'pull_request', 118, 'checks'))
        for change in [dict(tree=OTHER), dict(head=OTHER), dict(pr=119), dict(kind='quality')]:
            self.assertFalse(gate.matches(gate.evidence(artifact(**change)), HEAD, TREE, 'pull_request', 118, 'checks'))
        self.assertFalse(gate.matches(gate.evidence(artifact(event='push', pr=None)), HEAD, TREE, 'push', None, 'checks'))

    def test_archive_rejects_bad_member_and_oversize(self):
        bad = io.BytesIO()
        with zipfile.ZipFile(bad, 'w') as archive:
            archive.writestr('../checked-tree.json', '{}')
        with self.assertRaises(ValueError):
            gate.evidence(bad.getvalue())
        with self.assertRaises(ValueError):
            gate.evidence(b'x' * 17000)

    def test_require_both_evidence_and_success(self):
        def fake_api(path, binary=False):
            if '/runs?' in path:
                return {'workflow_runs': [run('push')] if 'develop-checks.yml' in path else [run()]}
            raise AssertionError(path)
        with patch.object(gate, 'api', side_effect=fake_api), patch.object(gate, 'checked', side_effect=[True, False, True, True]):
            self.assertEqual(gate.select(REPO, HEAD, TREE, 118, MERGE), 'pull_request')
        with patch.object(gate, 'api', side_effect=fake_api), patch.object(gate, 'checked', side_effect=[True, True]):
            self.assertEqual(gate.select(REPO, HEAD, TREE, 118, MERGE), 'push')
        with patch.object(gate, 'api', side_effect=fake_api), patch.object(gate, 'checked', side_effect=[False, True, False]):
            self.assertIsNone(gate.select(REPO, HEAD, TREE, 118, MERGE))

    def test_checked_verifies_commit_against_api(self):
        responses = [{'artifacts': [{'id': 42, 'name': 'develop-checks-1', 'expired': False}]},
                     artifact(), {'tree': {'sha': TREE}, 'parents': [{'sha': HEAD}]}]
        with patch.object(gate, 'api', side_effect=responses):
            self.assertTrue(gate.checked(run(), HEAD, TREE, 'pull_request', 118, 'checks'))
        responses[-1] = {'tree': {'sha': OTHER}, 'parents': [{'sha': HEAD}]}
        with patch.object(gate, 'api', side_effect=responses):
            self.assertFalse(gate.checked(run(), HEAD, TREE, 'pull_request', 118, 'checks'))


    def test_invalid_identity_is_rejected_without_using_its_commit(self):
        artifacts = {'artifacts': [{'id': 42, 'name': 'develop-quality-1', 'expired': False}]}
        for field in ('head', 'commit', 'tree'):
            for value in ('', 'HEAD', None, int('1' * 40)):
                with self.subTest(field=field, value=value):
                    raw = artifact(kind='quality', **{field: value})
                    with self.assertRaisesRegex(ValueError, 'identity: ' + field):
                        gate.evidence(raw)
                    log = io.StringIO()
                    with patch.object(gate, 'api', side_effect=[artifacts, raw]) as api, redirect_stdout(log):
                        self.assertFalse(gate.checked(run(), HEAD, TREE, 'pull_request', 118, 'quality'))
                    self.assertEqual(api.call_count, 2)
                    self.assertIn('Invalid check evidence identity: ' + field, log.getvalue())

    def test_corrupted_artifact_is_not_successful_evidence(self):
        artifacts = {'artifacts': [{'id': 42, 'name': 'develop-checks-1', 'expired': False}]}
        bad_json = io.BytesIO()
        with zipfile.ZipFile(bad_json, 'w') as archive:
            archive.writestr('checked-tree.json', '{')
        for raw in (b'not a zip', bad_json.getvalue()):
            with self.subTest(raw=raw), patch.object(gate, 'api', side_effect=[artifacts, raw]) as api, redirect_stdout(io.StringIO()):
                self.assertFalse(gate.checked(run(), HEAD, TREE, 'pull_request', 118, 'checks'))
                self.assertEqual(api.call_count, 2)

    def test_artifact_api_failure_is_not_silently_ignored(self):
        artifacts = {'artifacts': [{'id': 42, 'name': 'develop-checks-1', 'expired': False}]}
        with patch.object(gate, 'api', side_effect=[artifacts, subprocess.CalledProcessError(1, ['gh'])]):
            with self.assertRaises(subprocess.CalledProcessError):
                gate.checked(run(), HEAD, TREE, 'pull_request', 118, 'checks')

    def test_invalid_quality_evidence_leaves_preview_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            event = Path(tmp) / 'event.json'
            output = Path(tmp) / 'output'
            event.write_text('{}')
            output.write_text('')
            pr = {'number': 118, 'head': {'sha': HEAD, 'repo': {'full_name': REPO}},
                  'merge_commit_sha': MERGE}
            def fake_api(path, binary=False):
                if path == 'git/ref/heads/develop':
                    return {'object': {'sha': HEAD}}
                if path.startswith('pulls?'):
                    return [pr]
                if path.startswith('git/commits/'):
                    self.assertIn(path, [f'git/commits/{HEAD}', f'git/commits/{MERGE}'])
                    return {'tree': {'sha': TREE}, 'parents': [{'sha': HEAD}]}
                if '/runs?' in path:
                    if 'develop-checks.yml' in path:
                        return {'workflow_runs': []}
                    return {'workflow_runs': [run(id=2 if 'quality.yml' in path else 1)]}
                if path == 'actions/runs/1/artifacts?per_page=100':
                    return {'artifacts': [{'id': 41, 'name': 'develop-checks-1', 'expired': False}]}
                if path == 'actions/runs/2/artifacts?per_page=100':
                    return {'artifacts': [{'id': 42, 'name': 'develop-quality-1', 'expired': False}]}
                if path == 'actions/artifacts/41/zip':
                    return artifact()
                if path == 'actions/artifacts/42/zip':
                    return artifact(kind='quality', commit='')
                raise AssertionError(path)
            log = io.StringIO()
            with patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_EVENT_PATH=str(event), GITHUB_OUTPUT=str(output)), patch.object(gate, 'api', side_effect=fake_api), redirect_stdout(log):
                gate.main()
            self.assertEqual(output.read_text(), '')
            self.assertIn('Rejecting invalid quality evidence', log.getvalue())
            self.assertIn('retaining preview', log.getvalue())


class EvidenceWriterTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.workspace = self.root / 'checked workspace'
        self.workspace.mkdir()
        self.git('init', '-q')
        (self.workspace / 'tested.txt').write_text('tested tree')
        self.git('add', 'tested.txt')
        self.git('-c', 'user.name=CI test', '-c', 'user.email=ci@example.invalid',
                 'commit', '-q', '--no-gpg-sign', '-m', 'test checkout')
        self.commit = self.git('rev-parse', 'HEAD')
        self.tree = self.git('rev-parse', 'HEAD^{tree}')
        self.output = self.root / 'checked-tree.json'

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.workspace), *args], text=True).strip()

    def write(self, kind='checks', **overrides):
        env = os.environ | dict(GITHUB_WORKSPACE=str(self.workspace), GITHUB_SHA=self.commit,
                                GITHUB_EVENT_NAME='push', PR_HEAD='', PR_NUMBER='',
                                RUNNER_TEMP=str(self.root)) | overrides
        return subprocess.run(['bash', str(WRITER), kind], cwd=self.workspace, env=env,
                              capture_output=True, text=True)

    def test_both_workflow_kinds_record_actual_push_checkout(self):
        for kind in ('checks', 'quality'):
            with self.subTest(kind=kind):
                result = self.write(kind)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(self.output.read_text()),
                                 dict(head=self.commit, commit=self.commit, tree=self.tree,
                                      event='push', kind=kind, pr=None))

    def test_pull_request_quality_evidence_and_scoped_container_git_config(self):
        # Git uses this test flag to simulate a checkout owned by a different user.
        # The quality step must work without inheriting checkout's global config.
        result = self.write('quality', GITHUB_EVENT_NAME='pull_request', PR_HEAD=HEAD,
                            PR_NUMBER='118', GIT_TEST_ASSUME_DIFFERENT_OWNER='1',
                            GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(self.output.read_text())
        self.assertEqual(data, dict(head=HEAD, commit=self.commit, tree=self.tree,
                                   event='pull_request', kind='quality', pr=118))
        self.assertTrue(gate.matches(gate.evidence(artifact(**data)), HEAD, self.tree,
                                     'pull_request', 118, 'quality'))

    def test_checkout_mismatch_stops_before_writing_evidence(self):
        result = self.write(GITHUB_SHA=OTHER)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('checkout differs', result.stderr)
        self.assertFalse(self.output.exists())

    def test_failed_git_command_cannot_write_empty_identity(self):
        no_repo = self.root / 'not-a-checkout'
        no_repo.mkdir()
        result = self.write(GITHUB_WORKSPACE=str(no_repo))
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.output.exists())

    def test_missing_pr_head_or_number_is_not_replaced_with_merge_sha(self):
        for fields in (dict(PR_HEAD='', PR_NUMBER='118'), dict(PR_HEAD=HEAD, PR_NUMBER='')):
            with self.subTest(fields=fields):
                result = self.write('quality', GITHUB_EVENT_NAME='pull_request', **fields)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.output.exists())

    def test_unsupported_kind_and_event_are_not_evidence(self):
        for kind, event in (('other', 'push'), ('quality', 'workflow_dispatch')):
            with self.subTest(kind=kind, event=event):
                result = self.write(kind, GITHUB_EVENT_NAME=event)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.output.exists())


if __name__ == '__main__':
    unittest.main()
