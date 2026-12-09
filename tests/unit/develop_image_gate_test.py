import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile

spec = importlib.util.spec_from_file_location('develop_gate', Path(__file__).resolve().parents[2] / 'scripts/develop-image-gate.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
HEAD, MERGE, TREE, OTHER = (c * 40 for c in 'abcd')
REPO = 'owner/wcm'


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


if __name__ == '__main__':
    unittest.main()
