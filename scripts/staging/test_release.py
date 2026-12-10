import os
import stat
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from release import eligible, extract_dist, plan_event, plan_main_push, slot_for_branch

REPO = {'id': 42, 'full_name': 'org/game', 'default_branch': 'main'}
SHA = 'a' * 40
NEW_SHA = 'b' * 40
BRANCH = 'season/Test'


class ReleaseTests(unittest.TestCase):
    def push_event(self, **overrides):
        run = {
            'head_repository': {'id': 42}, 'event': 'push', 'conclusion': 'success',
            'head_branch': BRANCH, 'head_sha': SHA, 'id': 12, 'run_attempt': 2,
            'path': '.github/workflows/staging-build.yml',
        }
        run.update(overrides)
        return {'repository': REPO, 'workflow_run': run}

    def test_artifact_is_bound_to_attempt_and_slot_preserves_case(self):
        plan = plan_event('workflow_run', self.push_event())
        self.assertEqual('staging-dist-12-2', plan['artifact'])
        self.assertEqual(str(12), plan['run_id'])
        self.assertEqual(slot_for_branch(BRANCH), plan['slot'])
        self.assertNotEqual(plan['slot'], slot_for_branch(BRANCH.lower()))

    def test_unrelated_or_untrusted_runs_do_not_plan_upload(self):
        for overrides in (
            {'head_repository': {'id': 43}}, {'path': '.github/workflows/imposter.yml'},
            {'event': 'pull_request'}, {'head_branch': 'main'}, {'conclusion': 'failure'},
        ):
            with self.subTest(overrides=overrides):
                self.assertIsNone(plan_event('workflow_run', self.push_event(**overrides)))

    def test_retained_merged_branch_and_stale_publish_are_ineligible(self):
        with patch('release.branch_tip', return_value=SHA), patch('release.is_on_main', return_value=False), patch('release.was_merged', return_value=True):
            self.assertFalse(eligible('publish', BRANCH, SHA))
        with patch('release.branch_tip', return_value=NEW_SHA):
            self.assertFalse(eligible('publish', BRANCH, SHA))
            self.assertFalse(eligible('remove-merged', BRANCH, SHA))
            self.assertFalse(eligible('remove-deleted', BRANCH, ''))
        with patch('release.branch_tip', return_value=SHA), patch('release.is_on_main', return_value=False), patch('release.was_merged', return_value=False):
            self.assertTrue(eligible('publish', BRANCH, SHA))
            self.assertTrue(eligible('remove-merged', BRANCH, SHA))
        with patch('release.branch_tip', return_value=None):
            self.assertTrue(eligible('remove-deleted', BRANCH, ''))
            self.assertTrue(eligible('remove-merged', BRANCH, SHA))

    def test_manual_build_uses_resolved_tip_and_actual_run(self):
        with patch.dict(os.environ, {'GITHUB_RUN_ID': '88', 'GITHUB_RUN_ATTEMPT': '1'}), patch('release.branch_tip', return_value=SHA):
            plan = plan_event('workflow_dispatch', {'repository': REPO, 'inputs': {'branch': BRANCH}})
        self.assertEqual(SHA, plan['sha'])
        self.assertEqual('manual', plan['source'])
        self.assertEqual('staging-dist-88-1', plan['artifact'])

    def test_delete_ignores_tags(self):
        event = {'repository': REPO, 'ref_type': 'branch', 'ref': BRANCH}
        self.assertEqual('remove-deleted', plan_event('delete', event)['action'])
        event['ref_type'] = 'tag'
        self.assertIsNone(plan_event('delete', event))

    def test_main_push_selects_only_newly_merged_retained_tips(self):
        with tempfile.TemporaryDirectory() as repo:
            def git(*args, input=None):
                return subprocess.run(
                    ['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', *args],
                    cwd=repo, input=input, text=True, capture_output=True, check=True,
                ).stdout.strip()

            git('init', '-q')
            tree = git('mktree', input='')
            before = git('commit-tree', tree, '-m', 'old main')
            merged = git('commit-tree', tree, '-p', before, '-m', 'feature')
            advanced = git('commit-tree', tree, '-p', merged, '-m', 'new feature commit')
            other = git('commit-tree', tree, '-p', before, '-m', 'unrelated feature')
            after = git('commit-tree', tree, '-p', before, '-p', merged, '-m', 'merge')
            for name, sha in (
                ('main', after), ('old', before), ('feature/Лёд#2', merged),
                ('feature/advanced', advanced), ('feature/other', other),
            ):
                git('update-ref', f'refs/remotes/origin/{name}', sha)
            git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
            event = {'repository': REPO, 'ref': 'refs/heads/main', 'before': before, 'after': after}
            def pull(branch, sha, repository):
                return {
                    'merged_at': '2026-12-10', 'merge_commit_sha': after,
                    'head': {'ref': branch, 'sha': sha, 'repo': {'id': repository}},
                    'base': {'ref': 'main'},
                }

            with patch('release.api', return_value=[
                pull('feature/Лёд#2', merged, 42),
                pull('feature/squashed', other, 42),
                pull('feature/fork', advanced, 123),
                dict(pull('feature/unmerged', advanced, 42), merged_at=None),
                dict(pull('feature/old-association', advanced, 42), merge_commit_sha=before),
            ]) as api:
                self.assertEqual([{
                    'action': 'remove-main', 'branch': 'feature/Лёд#2', 'sha': merged,
                    'slot': slot_for_branch('feature/Лёд#2'),
                }, {
                    'action': 'remove-merged', 'branch': 'feature/squashed', 'sha': other,
                    'slot': slot_for_branch('feature/squashed'),
                }], plan_main_push(event, cwd=repo))
                api.assert_called_once_with(f'/commits/{after}/pulls')
            event['before'] = '0' * 40
            self.assertEqual([], plan_main_push(event, cwd=repo))

    def test_main_ancestry_blocks_resurrection_and_only_cleans_matching_tip(self):
        with patch('release.branch_tip', return_value=SHA), patch('release.is_on_main', return_value=True):
            self.assertFalse(eligible('publish', BRANCH, SHA))
            self.assertTrue(eligible('remove-main', BRANCH, SHA))
        with patch('release.branch_tip', return_value=SHA), patch('release.is_on_main', return_value=False):
            self.assertFalse(eligible('remove-main', BRANCH, SHA))
        with patch('release.branch_tip', return_value=NEW_SHA), patch('release.is_on_main', return_value=True):
            self.assertFalse(eligible('remove-main', BRANCH, SHA))

    def test_extract_regular_and_reject_bad_zip_entries(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'dist.zip'
            dist = Path(temporary) / 'dist'
            with zipfile.ZipFile(archive, 'w') as package:
                package.writestr('index.html', '<!doctype html>')
            extract_dist(archive, dist)
            self.assertEqual('<!doctype html>', (dist / 'index.html').read_text())
            for name in ('../escape', '/absolute', 'folder/../escape', 'back\\slash'):
                with self.subTest(name=name), zipfile.ZipFile(archive, 'w') as package:
                    package.writestr(name, 'invalid')
                with self.assertRaises(ValueError):
                    extract_dist(archive, dist)
            symlink = zipfile.ZipInfo('link')
            symlink.create_system = 3
            symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
            with zipfile.ZipFile(archive, 'w') as package:
                package.writestr(symlink, '../release.py')
            with self.assertRaises(ValueError):
                extract_dist(archive, dist)


if __name__ == '__main__':
    unittest.main()
