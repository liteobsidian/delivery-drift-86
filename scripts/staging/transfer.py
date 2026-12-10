#!/usr/bin/env python3
"""Publish or remove one verified staging slot through the production SFTP account."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import errno
import hashlib
from http.client import HTTPException
import os
from pathlib import Path
import re
import stat
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4


HOST = '77.91.79.89'
HOST_KEY = 'AAAAC3NzaC1lZDI1NTE5AAAAIGSTevbhYvJwU14G8b71DE1Th992kQ1cdl9I2USp8p8e'
USER = 'drift-game-deploy'
SITE = 'https://drift-game.liteobsidian.ru'
STAGE = '/public/stg'
SLOT = re.compile(r'v-[a-f0-9]{24}')
ASSET = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,254}')
UPLOAD = re.compile(r'\.upload-[a-f0-9]{32}')
MANIFEST = 'SHA256SUMS'
INDEX = 'index.html'
MARKER = b'<meta name="delivery-drift-staging" content="1">'
WORKER = 'asset-worker.js'
REQUIRED_ROOT = {INDEX, WORKER, 'staging-version.json'}
OPTIONAL_ROOT = {'ASSET-CREDITS.txt', 'Rubik-OFL.txt', 'dependency-licenses.md', 'delivery-drift.svg'}
MANIFEST_LINE = re.compile(rb'([a-f0-9]{64}) [ *]([A-Za-z0-9/._-]+)')


def validate_slot(slot):
    if not SLOT.fullmatch(slot):
        raise ValueError('Expected a staging slot in the form v-<24 lowercase hex characters>.')


@contextmanager
def local_directory(path, *, dir_fd=None):
    info = os.stat(path, dir_fd=dir_fd, follow_symlinks=False)
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError(f'Expected a real directory at {path}.')
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dir_fd)
    try:
        yield fd
    finally:
        os.close(fd)


def read_file(directory, name):
    info = os.stat(name, dir_fd=directory, follow_symlinks=False)
    if not stat.S_ISREG(info.st_mode):
        raise ValueError(f'Expected a regular staging file at {name}.')
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, 'rb') as file:
        if not stat.S_ISREG(os.fstat(file.fileno()).st_mode):
            raise ValueError(f'Expected a regular staging file at {name}.')
        return file.read()


def read_dist(dist):
    """Snapshot and verify the exact artifact before opening any SFTP connection."""
    with local_directory(dist) as root:
        required_entries = REQUIRED_ROOT | {MANIFEST, 'assets'}
        entries = set(os.listdir(root))
        if not required_entries <= entries <= required_entries | OPTIONAL_ROOT:
            raise ValueError('Unexpected or missing root entries in the staging artifact.')
        manifest = read_file(root, MANIFEST)
        files = {name: read_file(root, name) for name in entries - {MANIFEST, 'assets'}}
        with local_directory('assets', dir_fd=root) as assets:
            names = sorted(os.listdir(assets))
            if not names or any(not ASSET.fullmatch(name) for name in names):
                raise ValueError('Expected one or more safely named staging assets.')
            files.update({f'assets/{name}': read_file(assets, name) for name in names})

    declared = {}
    for line in manifest.removesuffix(b'\n').split(b'\n'):
        match = MANIFEST_LINE.fullmatch(line)
        if not match:
            raise ValueError(f'Invalid line in {MANIFEST}.')
        digest, raw_name = match.groups()
        name = raw_name.decode('ascii')
        if name in declared or name not in files:
            raise ValueError(f'Unexpected or duplicate entry in {MANIFEST}: {name}.')
        declared[name] = digest.decode('ascii')
    actual = {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}
    if declared != actual:
        raise ValueError(f'{MANIFEST} does not match the staging files.')
    if MARKER not in files[INDEX]:
        raise ValueError('The staging marker is missing from index.html.')
    return {**files, MANIFEST: manifest}


def remote_mode(sftp, path):
    try:
        mode = sftp.lstat(path).st_mode
    except OSError as error:
        if error.errno == errno.ENOENT:
            return None
        raise
    if mode is None:
        raise ValueError(f'SFTP did not report a file type for {path}.')
    return mode


def remote_directory(sftp, path, *, create=False):
    mode = remote_mode(sftp, path)
    if mode is None and create:
        try:
            sftp.mkdir(path)
        except OSError as error:
            # Other slots can initialize the shared staging parent concurrently.
            if error.errno not in (None, errno.EEXIST) or remote_mode(sftp, path) is None:
                raise
        mode = remote_mode(sftp, path)
    if mode is None:
        if create:
            raise FileNotFoundError(f'The SFTP directory could not be created at {path}.')
        return False
    if not stat.S_ISDIR(mode):
        raise ValueError(f'Expected a real SFTP directory at {path}.')
    return True


def remote_files(sftp, directory, allowed, *, skip=()):
    files = set()
    for name in sftp.listdir(directory):
        if name in skip:
            continue
        if not allowed(name):
            raise ValueError(f'Unexpected SFTP entry in {directory}: {name!r}.')
        mode = remote_mode(sftp, f'{directory}/{name}')
        if mode is None or not stat.S_ISREG(mode):
            raise ValueError(f'Expected a regular SFTP file at {directory}/{name}.')
        files.add(name)
    return files


def slot_contents(sftp, slot_dir, *, create=False):
    if not remote_directory(sftp, '/public'):
        raise FileNotFoundError('The SFTP public directory is missing.')
    if not remote_directory(sftp, STAGE, create=create):
        return None
    if not remote_directory(sftp, slot_dir, create=create):
        return None
    assets_dir = f'{slot_dir}/assets'
    has_assets = remote_directory(sftp, assets_dir, create=create)
    allowed_root = REQUIRED_ROOT | OPTIONAL_ROOT | {MANIFEST}
    files = remote_files(sftp, slot_dir, lambda name: name in allowed_root or UPLOAD.fullmatch(name),
                         skip=('assets',) if has_assets else ())
    if has_assets:
        files.update(f'assets/{name}' for name in remote_files(sftp, assets_dir, ASSET.fullmatch))
    return files, has_assets


def publish(sftp, slot, files):
    validate_slot(slot)
    required = REQUIRED_ROOT | {MANIFEST}
    assets = files.keys() - (required | OPTIONAL_ROOT)
    if not required <= files.keys() or not assets or any(
        not name.startswith('assets/') or not ASSET.fullmatch(name.removeprefix('assets/'))
        for name in assets
    ):
        raise ValueError('Unexpected or missing upload paths for the staging slot.')
    order = sorted(assets)
    order.extend(sorted((files.keys() & (REQUIRED_ROOT | OPTIONAL_ROOT)) - {INDEX, WORKER}))
    order.extend((WORKER, MANIFEST, INDEX))
    slot_dir = f'{STAGE}/{slot}'
    slot_contents(sftp, slot_dir, create=True)
    for name in order:
        temporary = f'{slot_dir}/.upload-{uuid4().hex}'
        with sftp.open(temporary, 'wx') as destination:
            destination.write(files[name])
        sftp.posix_rename(temporary, f'{slot_dir}/{name}')


def remove(sftp, slot):
    validate_slot(slot)
    slot_dir = f'{STAGE}/{slot}'
    contents = slot_contents(sftp, slot_dir)
    if contents is None:
        return set()
    files, has_assets = contents
    if INDEX in files:
        sftp.remove(f'{slot_dir}/{INDEX}')
    for name in sorted(files - {INDEX}):
        sftp.remove(f'{slot_dir}/{name}')
    if has_assets:
        sftp.rmdir(f'{slot_dir}/assets')
    sftp.rmdir(slot_dir)
    return {name for name in files if not UPLOAD.fullmatch(name)}


@contextmanager
def open_sftp(key):
    try:
        import paramiko
    except ImportError as error:
        raise RuntimeError('Install python3-paramiko or add Paramiko to the Python environment.') from error

    with paramiko.SSHClient() as client:
        pin = paramiko.Ed25519Key(data=base64.b64decode(HOST_KEY))
        client.get_host_keys().add(HOST, pin.get_name(), pin)
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
        try:
            client.connect(HOST, port=22, username=USER, key_filename=os.fspath(key),
                           allow_agent=False, look_for_keys=False,
                           timeout=10, banner_timeout=10, auth_timeout=10)
            with client.open_sftp() as sftp:
                sftp.get_channel().settimeout(30)
                yield sftp
        except paramiko.SSHException as error:
            raise RuntimeError(f'SFTP failed: {error}') from error


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verify_https(url, expected):
    request = Request(url, headers={'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity'})
    opener = build_opener(NoRedirect())
    expected_status = 404 if expected is None else 200
    for attempt in range(3):
        try:
            with opener.open(request, timeout=30) as response:
                status = response.status
                if status == expected_status == 404:
                    return
                if status == expected_status == 200:
                    if response.read(len(expected) + 1) == expected:
                        return
                    problem = 'response bytes differ from the staging artifact'
                else:
                    problem = f'HTTP {status}, expected {expected_status}'
        except HTTPError as error:
            with error:
                if error.code == expected_status == 404:
                    return
            problem = f'HTTP {error.code}, expected {expected_status}'
        except (URLError, OSError, HTTPException) as error:
            problem = str(error)
        if attempt < 2:
            time.sleep(2 ** attempt)
    raise RuntimeError(f'HTTPS verification failed for {url}: {problem}.')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('publish', 'remove'))
    parser.add_argument('--slot', required=True)
    parser.add_argument('--key', required=True, type=Path)
    parser.add_argument('--dist', type=Path)
    args = parser.parse_args(argv)
    try:
        validate_slot(args.slot)
        url = f'{SITE}/stg/{args.slot}/'
        if args.action == 'publish':
            files = read_dist(args.dist if args.dist is not None else Path('dist'))
            with open_sftp(args.key) as sftp:
                publish(sftp, args.slot, files)
            checks = {url + name: data for name, data in files.items()}
            checks[url] = files[INDEX]
        else:
            if args.dist is not None:
                raise ValueError('--dist is only used for publish.')
            with open_sftp(args.key) as sftp:
                files = remove(sftp, args.slot)
            checks = {url + name: None for name in files | {INDEX, MANIFEST}}
            checks[url] = None
        with ThreadPoolExecutor(max_workers=4) as executor:
            list(executor.map(verify_https, checks, checks.values()))
    except (OSError, EOFError, ValueError, RuntimeError) as error:
        parser.exit(1, f'{error}\n')
    print(url)


if __name__ == '__main__':
    main()
