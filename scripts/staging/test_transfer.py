from contextlib import redirect_stdout
import errno
import hashlib
from io import BytesIO, StringIO
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from scripts.staging import transfer


SLOT = 'v-' + 'a' * 24
NEIGHBOR = 'v-' + 'b' * 24
URL = f'https://drift-game.liteobsidian.ru/stg/{SLOT}/'
MARKER = b'<meta name="delivery-drift-staging" content="1">'
ROOT_FILES = {
    'index.html': MARKER,
    'asset-worker.js': b'worker',
    'staging-version.json': b'{}',
    'ASSET-CREDITS.txt': b'credits',
    'Rubik-OFL.txt': b'font',
    'dependency-licenses.md': b'licenses',
    'delivery-drift.svg': b'<svg/>',
    'assets/route-12345678.bin': b'route',
}


class LocalSFTP:
    def __init__(self, base):
        self.base = base
        self.renames = []
        self.failure = None

    def path(self, remote):
        return self.base / remote.removeprefix('/')

    def lstat(self, remote):
        return SimpleNamespace(st_mode=self.path(remote).lstat().st_mode)

    def mkdir(self, remote):
        self.path(remote).mkdir()

    def listdir(self, remote):
        return [entry.name for entry in self.path(remote).iterdir()]

    def open(self, remote, mode):
        if mode != 'wx':
            raise AssertionError(f'Expected an exclusive temporary file, got {mode}')
        return self.path(remote).open('xb')

    def posix_rename(self, source, target):
        if target == self.failure:
            raise OSError('upload interrupted')
        self.path(source).replace(self.path(target))
        self.renames.append(target)

    def remove(self, remote):
        self.path(remote).unlink()

    def rmdir(self, remote):
        self.path(remote).rmdir()


class TransferTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        base = Path(directory.name)
        self.dist = base / 'dist'
        self.dist.mkdir()
        (self.dist / 'assets').mkdir()
        for name, data in ROOT_FILES.items():
            (self.dist / name).write_bytes(data)
        self.write_manifest(ROOT_FILES)
        self.sftp = LocalSFTP(base / 'remote')
        public = self.sftp.path('/public')
        (public / 'stg' / NEIGHBOR).mkdir(parents=True)
        self.neighbor = public / 'stg' / NEIGHBOR / 'index.html'
        self.neighbor.write_bytes(b'neighbor')
        self.production = public / 'index.html'
        self.production.write_bytes(b'production')
        self.remote_slot = f'/public/stg/{SLOT}'

    def write_manifest(self, files):
        manifest = ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in files.items())
        (self.dist / 'SHA256SUMS').write_text(manifest, encoding='ascii')

    def assert_other_sites_unchanged(self):
        self.assertEqual(self.neighbor.read_bytes(), b'neighbor')
        self.assertEqual(self.production.read_bytes(), b'production')

    def test_partial_publish_can_be_retried_and_index_is_published_last(self):
        files = transfer.read_dist(self.dist)
        self.sftp.failure = self.remote_slot + '/index.html'
        with self.assertRaisesRegex(OSError, 'interrupted'):
            transfer.publish(self.sftp, SLOT, files)
        self.assertFalse(self.sftp.path(self.remote_slot + '/index.html').exists())

        self.sftp.failure = None
        self.sftp.renames.clear()
        transfer.publish(self.sftp, SLOT, files)
        self.assertEqual(self.sftp.renames[-1], self.remote_slot + '/index.html')
        self.assertLess(self.sftp.renames.index(self.remote_slot + '/assets/route-12345678.bin'),
                        self.sftp.renames.index(self.remote_slot + '/asset-worker.js'))
        for name, data in files.items():
            self.assertEqual(self.sftp.path(f'{self.remote_slot}/{name}').read_bytes(), data)
        self.assert_other_sites_unchanged()

    def test_removal_deletes_only_its_slot_and_is_idempotent(self):
        files = transfer.read_dist(self.dist)
        transfer.publish(self.sftp, SLOT, files)
        old_asset = 'assets/obsolete-12345678.bin'
        self.sftp.path(f'{self.remote_slot}/{old_asset}').write_bytes(b'obsolete')
        removed = transfer.remove(self.sftp, SLOT)
        self.assertIn(old_asset, removed)
        self.assertFalse(self.sftp.path(self.remote_slot).exists())
        self.assertEqual(transfer.remove(self.sftp, SLOT), set())
        self.assert_other_sites_unchanged()

    def test_missing_stage_parents_are_created_on_publish_and_ignored_on_remove(self):
        self.neighbor.unlink()
        self.neighbor.parent.rmdir()
        staging = self.sftp.path('/public/stg')
        staging.rmdir()
        self.assertEqual(transfer.remove(self.sftp, SLOT), set())
        self.assertFalse(staging.exists())
        transfer.publish(self.sftp, SLOT, transfer.read_dist(self.dist))
        self.assertTrue(self.sftp.path(self.remote_slot + '/index.html').is_file())
        self.assertEqual(self.production.read_bytes(), b'production')

    def test_legacy_artifact_can_omit_optional_files(self):
        names = {'ASSET-CREDITS.txt', 'Rubik-OFL.txt', 'dependency-licenses.md', 'delivery-drift.svg'}
        for name in names:
            (self.dist / name).unlink()
        self.write_manifest({name: data for name, data in ROOT_FILES.items() if name not in names})
        transfer.publish(self.sftp, SLOT, transfer.read_dist(self.dist))
        self.assertTrue(self.sftp.path(f'{self.remote_slot}/staging-version.json').is_file())
        for name in names:
            self.assertFalse(self.sftp.path(f'{self.remote_slot}/{name}').exists())

    def test_remote_asset_symlink_cannot_change_production(self):
        self.sftp.path(self.remote_slot + '/assets').mkdir(parents=True)
        self.sftp.path(self.remote_slot + '/assets/route-12345678.bin').symlink_to(self.production)
        for action in [
            lambda: transfer.publish(self.sftp, SLOT, transfer.read_dist(self.dist)),
            lambda: transfer.remove(self.sftp, SLOT),
        ]:
            with self.assertRaises(ValueError):
                action()
        self.assert_other_sites_unchanged()

    def test_remote_errors_fail_closed(self):
        with patch.object(self.sftp, 'lstat', side_effect=PermissionError(errno.EACCES, 'denied')):
            with self.assertRaises(PermissionError):
                transfer.remove(self.sftp, SLOT)
        with patch.object(self.sftp, 'lstat', side_effect=ConnectionError('offline')):
            with self.assertRaises(ConnectionError):
                transfer.remove(self.sftp, SLOT)
        self.sftp.path(self.remote_slot).symlink_to(self.neighbor.parent, target_is_directory=True)
        for action in [
            lambda: transfer.publish(self.sftp, SLOT, transfer.read_dist(self.dist)),
            lambda: transfer.remove(self.sftp, SLOT),
        ]:
            with self.assertRaises(ValueError):
                action()
        self.assert_other_sites_unchanged()

    def test_local_rejects_artifact_extra_entries_and_symlinks(self):
        with self.subTest('extra root file'):
            stray = self.dist / 'extra'
            stray.touch()
            with self.assertRaises(ValueError):
                transfer.read_dist(self.dist)
            stray.unlink()
        with self.subTest('asset dotfile'):
            stray = self.dist / 'assets' / '.dotfile.bin'
            stray.touch()
            with self.assertRaises(ValueError):
                transfer.read_dist(self.dist)
            stray.unlink()
        with self.subTest('nested directory'):
            stray.mkdir()
            with self.assertRaises(ValueError):
                transfer.read_dist(self.dist)
            stray.rmdir()
        with self.subTest('symlink with matching content'):
            worker = self.dist / 'asset-worker.js'
            outside = self.dist.parent / 'worker.js'
            worker.rename(outside)
            worker.symlink_to(outside)
            with self.assertRaises(ValueError):
                transfer.read_dist(self.dist)

    def test_manifest_and_staging_marker_are_validated(self):
        files = dict(ROOT_FILES, **{'index.html': b'production index'})
        (self.dist / 'index.html').write_bytes(files['index.html'])
        self.write_manifest(files)
        with self.assertRaisesRegex(ValueError, 'staging marker'):
            transfer.read_dist(self.dist)
        (self.dist / 'index.html').write_bytes(MARKER)
        with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
            transfer.read_dist(self.dist)
        self.write_manifest(ROOT_FILES)
        with (self.dist / 'SHA256SUMS').open('ab') as manifest:
            manifest.write(b'0' * 64 + b'  ../index.html\n')
        with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
            transfer.read_dist(self.dist)

    def test_invalid_slot_is_rejected_before_access(self):
        with patch.object(self.sftp, 'lstat') as stat:
            with self.assertRaises(ValueError):
                transfer.publish(self.sftp, f'{SLOT}/../../', {})
            with self.assertRaises(ValueError):
                transfer.remove(self.sftp, 'v-' + 'A' * 24)
            stat.assert_not_called()

    def test_raw_upload_paths_are_validated_before_sftp_access(self):
        files = transfer.read_dist(self.dist)
        files['assets/../../index.html'] = b'escape'
        with patch.object(self.sftp, 'lstat') as stat:
            with self.assertRaises(ValueError):
                transfer.publish(self.sftp, SLOT, files)
            stat.assert_not_called()

    def test_https_requires_exact_bytes_or_404(self):
        class Response(BytesIO):
            status = 200

        with patch('scripts.staging.transfer.build_opener') as opener, patch('scripts.staging.transfer.time.sleep'):
            http = opener.return_value
            http.open.return_value = Response(b'new')
            transfer.verify_https(URL, b'new')
            self.assertEqual(http.open.call_args.args[0].full_url, URL)
            self.assertIsInstance(opener.call_args.args[0], transfer.NoRedirect)
            self.assertIsNone(transfer.NoRedirect().redirect_request(None, None, 302, '', {}, URL))

            http.open.side_effect = lambda *a, **k: Response(b'old')
            with self.assertRaisesRegex(RuntimeError, 'response bytes differ'):
                transfer.verify_https(URL, b'new')

            http.open.side_effect = [HTTPError(URL, 404, '', {}, BytesIO())]
            transfer.verify_https(URL, None)

            for status in (301, 403, 500):
                http.open.side_effect = [HTTPError(URL, status, '', {}, BytesIO()) for _ in range(3)]
                with self.assertRaisesRegex(RuntimeError, f'HTTP {status}, expected 404'):
                    transfer.verify_https(URL, None)

    def test_cli_uses_exact_https_slot_urls(self):
        with patch('scripts.staging.transfer.open_sftp') as session:
            session.return_value.__enter__.return_value = self.sftp
            with patch('scripts.staging.transfer.verify_https') as verify:
                output = StringIO()
                with redirect_stdout(output):
                    transfer.main(['publish', '--slot', SLOT, '--key', '/key', '--dist', str(self.dist)])
                self.assertEqual(output.getvalue(), URL + '\n')
                checks = {call.args[0]: call.args[1] for call in verify.call_args_list}
                self.assertEqual(checks, {
                    **{URL + name: data for name, data in ROOT_FILES.items()},
                    URL: MARKER,
                    URL + 'SHA256SUMS': (self.dist / 'SHA256SUMS').read_bytes(),
                })
                verify.reset_mock()
                output = StringIO()
                with redirect_stdout(output):
                    transfer.main(['remove', '--slot', SLOT, '--key', '/key'])
                self.assertEqual(output.getvalue(), URL + '\n')
                checks = {call.args[0]: call.args[1] for call in verify.call_args_list}
                self.assertEqual(checks, {url: None for url in [
                    URL, URL + 'SHA256SUMS', *(URL + name for name in ROOT_FILES)
                ]})


if __name__ == '__main__':
    unittest.main()
