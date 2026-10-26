import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


def load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


checks = load('check')
github = load('github')


class WorkflowTests(unittest.TestCase):
    def test_product_missing_package_fails(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(checks, 'ROOT', Path(directory)):
            with self.assertRaisesRegex(ValueError, 'Thiếu package.json'):
                checks.plan('product')

    def test_product_missing_required_script_fails(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(checks, 'ROOT', Path(directory)):
            (Path(directory) / 'package.json').write_text(json.dumps({'scripts': {'lint': 'eslint .'}}))
            with self.assertRaisesRegex(ValueError, 'typecheck'):
                checks.plan('product')
            self.assertEqual(checks.plan('product', ['lint']), [('lint', ['pnpm', 'run', 'lint'])])

    def test_repo_cannot_claim_product_checks(self):
        with self.assertRaises(ValueError):
            checks.plan('repo', ['e2e'])

    def test_failed_check_logged_and_dirty_tree_not_sha_evidence(self):
        with patch.object(checks, 'git', side_effect=['abc', ' M file', 'abc', ' M file']):
            report = checks.execute('repo', [('deliberate-failure', [checks.sys.executable, '-c', 'raise SystemExit(7)'])])
        self.assertEqual(report['results'][0]['exit_code'], 7)
        self.assertTrue(Path(report['results'][0]['log']).exists())
        self.assertFalse(report['valid_clean_sha_evidence'])

    def test_check_on_clean_unchanged_sha_has_evidence(self):
        with patch.object(checks, 'git', side_effect=['abc', '', 'abc', '']):
            report = checks.execute('repo', [('ok', [checks.sys.executable, '-c', 'pass'])])
        self.assertTrue(report['valid_clean_sha_evidence'])
        self.assertEqual(report['qa_verdict'], 'NOT_EVALUATED')

    def test_stale_ci_not_used_and_head_change_reported(self):
        responses = [
            {'headRefOid': 'new', 'headRefName': 'feature'},
            [{'headSha': 'old', 'databaseId': 1}, {'headSha': 'new', 'databaseId': 2}],
            {'jobs': [{'conclusion': 'skipped'}]},
            {'headRefOid': 'newer'},
        ]
        with patch.object(github, 'gh', side_effect=responses):
            result = github.snapshot('12')
        self.assertEqual([r['databaseId'] for r in result['ci']], [2])
        self.assertEqual(result['qa_verdict'], 'NOT_EVALUATED')
        self.assertTrue(any('đổi SHA' in item for item in result['limitations']))

    def test_ci_permission_failure_is_not_pass(self):
        with patch.object(github, 'gh', side_effect=[
            {'headRefOid': 'new', 'headRefName': 'feature'}, RuntimeError('403')
        ]):
            result = github.snapshot('12')
        self.assertEqual(result['ci'], [])
        self.assertIn('403', result['limitations'])
        self.assertEqual(result['qa_verdict'], 'NOT_EVALUATED')

    def test_no_run_is_explicit(self):
        with patch.object(github, 'gh', side_effect=[
            {'headRefOid': 'new', 'headRefName': 'feature'}, [], {'headRefOid': 'new'}
        ]):
            result = github.snapshot('12')
        self.assertTrue(any('Không tìm thấy' in item for item in result['limitations']))


if __name__ == '__main__':
    unittest.main()
