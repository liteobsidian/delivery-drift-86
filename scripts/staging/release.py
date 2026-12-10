"""Plan staging releases from GitHub event data and download build files as data."""

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

BUILD_WORKFLOW = '.github/workflows/staging-build.yml'
MAX_DIST_SIZE = 1024 ** 3


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def api_request(path):
    base = os.environ['GITHUB_API_URL']
    repository = os.environ['GITHUB_REPOSITORY']
    return Request(f'{base}/repos/{repository}{path}', headers={
        'Accept': 'application/vnd.github+json',
        'Authorization': f'Bearer {os.environ["GH_TOKEN"]}',
        'X-GitHub-Api-Version': '2022-11-28',
    })


def api(path):
    with build_opener(NoRedirect()).open(api_request(path), timeout=30) as response:
        return json.load(response)


def branch_tip(branch):
    ref = f'refs/heads/{branch}'
    try:
        result = api(f'/git/ref/heads/{quote(branch)}')
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    if result['ref'] != ref:
        raise ValueError('GitHub returned a different branch reference')
    return result['object']['sha']


def is_on_main(sha):
    comparison = api(f'/compare/main...{sha}?per_page=1')
    return comparison['merge_base_commit']['sha'] == sha


def was_merged(branch, sha):
    repository = os.environ['GITHUB_REPOSITORY']
    owner = repository.split('/')[0]
    page = 1
    while True:
        params = urlencode({
            'state': 'closed', 'head': f'{owner}:{branch}', 'base': 'main',
            'per_page': 100, 'page': page,
        })
        pulls = api(f'/pulls?{params}')
        for pull in pulls:
            head = pull['head']
            if (pull['merged_at'] and head['ref'] == branch and head['sha'] == sha
                    and (head['repo'] or {}).get('full_name') == repository):
                return True
        if len(pulls) < 100:
            return False
        page += 1


def slot_for_branch(branch):
    return 'v-' + hashlib.sha256(branch.encode('utf-8')).hexdigest()[:24]


def plan_event(event_name, event):
    repo = event['repository']
    if repo['default_branch'] != 'main':
        return None

    action, source, sha, run_id, attempt = 'publish', '', '', '', ''
    if event_name == 'workflow_run':
        run = event['workflow_run']
        if (run['event'] != 'push' or run['conclusion'] != 'success'
                or (run['head_repository'] or {}).get('id') != repo['id']
                or run['path'].split('@', 1)[0] != BUILD_WORKFLOW):
            return None
        branch, sha = run['head_branch'], run['head_sha']
        source, run_id, attempt = 'push', str(run['id']), str(run['run_attempt'])
    elif event_name == 'workflow_dispatch':
        branch = event['inputs']['branch']
        source = 'manual'
        # On a failed-job retry, the original successful plan remains bound to
        # its selected artifact. Rerunning the whole workflow creates a new plan.
        run_id, attempt = os.environ['GITHUB_RUN_ID'], os.environ['GITHUB_RUN_ATTEMPT']
    elif event_name == 'delete' and event['ref_type'] == 'branch':
        action, branch = 'remove-deleted', event['ref']
    else:
        return None

    # A branch name must fit on one workflow output line. Git refs cannot
    # contain ASCII control characters, including newlines.
    if not branch or branch == 'main' or re.search(r'[\x00-\x20\x7f]', branch):
        return None
    if source == 'manual':
        sha = branch_tip(branch)
        if sha is None:
            raise ValueError('Requested staging branch does not exist')
    if action != 'remove-deleted' and not re.fullmatch(r'[a-f0-9]{40}', sha):
        raise ValueError('Invalid staging commit SHA')

    return {
        'action': action, 'branch': branch, 'sha': sha, 'slot': slot_for_branch(branch),
        'source': source, 'run_id': run_id,
        'artifact': f'staging-dist-{run_id}-{attempt}' if source else '',
    }


def plan_main_push(event, *, cwd=None):
    if (event['repository']['default_branch'] != 'main'
            or event['ref'] != 'refs/heads/main' or event.get('deleted')):
        return []
    before, after = event['before'], event['after']
    if not all(re.fullmatch(r'[a-f0-9]{40}', sha) for sha in (before, after)):
        raise ValueError('Invalid main push revision')
    if before == '0' * 40:
        return []

    # The preceding main tip is already available in a full checkout after
    # a normal push. A forced update can leave it outside the fetched history.
    old_tip = subprocess.run(
        ['git', 'cat-file', '-e', f'{before}^{{commit}}'],
        cwd=cwd, stderr=subprocess.DEVNULL,
    )
    if old_tip.returncode != 0:
        subprocess.run(['git', 'fetch', '--no-tags', 'origin', before], cwd=cwd, check=True)

    prefix = 'refs/remotes/origin/'
    refs = subprocess.check_output([
        'git', 'for-each-ref', f'--merged={after}', f'--no-merged={before}',
        '--format=%(objectname) %(refname)', prefix,
    ], cwd=cwd, encoding='utf-8')
    plans = []
    for line in refs.split('\n'):
        if not line:
            continue
        sha, ref = line.split(' ', 1)
        branch = ref.removeprefix(prefix)
        if branch not in ('main', 'HEAD'):
            plans.append({
                'action': 'remove-main', 'branch': branch, 'sha': sha, 'slot': slot_for_branch(branch),
            })
    # Squash and rebase produce different commit IDs than the source tip.
    # GitHub records the PR that introduced each resulting main commit.
    revisions = subprocess.check_output(
        ['git', 'rev-list', '--first-parent', f'{before}..{after}'],
        cwd=cwd, encoding='ascii',
    ).splitlines()
    known = {(plan['branch'], plan['sha']) for plan in plans}
    for revision in revisions:
        pulls = api(f'/commits/{revision}/pulls')
        for pull in pulls:
            head = pull['head']
            branch, sha = head['ref'], head['sha']
            if (not pull['merged_at'] or pull['merge_commit_sha'] != revision
                    or pull['base']['ref'] != 'main'
                    or (head['repo'] or {}).get('id') != event['repository']['id']
                    or branch == 'main' or (branch, sha) in known):
                continue
            plans.append({
                'action': 'remove-merged', 'branch': branch, 'sha': sha, 'slot': slot_for_branch(branch),
            })
            known.add((branch, sha))
    return plans


def eligible(action, branch, sha):
    tip = branch_tip(branch)
    if action == 'publish':
        return tip == sha and not is_on_main(sha) and not was_merged(branch, sha)
    if action == 'remove-deleted':
        return tip is None
    if action == 'remove-main':
        return tip in (None, sha) and is_on_main(sha)
    if action == 'remove-merged':
        return tip is None or tip == sha
    raise ValueError('Unknown staging action')


def extract_dist(archive, dist):
    with zipfile.ZipFile(archive) as package:
        entries = package.infolist()
        if sum(entry.file_size for entry in entries) > MAX_DIST_SIZE:
            raise ValueError('Staging archive is too large')
        destinations = set()
        for entry in entries:
            name = entry.orig_filename
            relative = PurePosixPath(name)
            mode = stat.S_IFMT(entry.external_attr >> 16)
            if (not name or name.startswith('/') or '\\' in name or '\0' in name
                    or any(part in ('', '.', '..') for part in name.rstrip('/').split('/'))
                    or mode not in (0, stat.S_IFREG, stat.S_IFDIR)
                    or relative in destinations):
                raise ValueError(f'Unsafe staging archive entry {name!r}')
            destinations.add(relative)

        dist.mkdir()
        for entry in entries:
            destination = dist / entry.filename
            if entry.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with package.open(entry) as source, destination.open('xb') as target:
                    shutil.copyfileobj(source, target)


def download_dist(run_id, name, dist):
    if not run_id.isascii() or not run_id.isdecimal():
        raise ValueError('Invalid originating run ID')
    listing = api(f'/actions/runs/{run_id}/artifacts?{urlencode({"name": name})}')
    matching = [entry for entry in listing['artifacts'] if entry['name'] == name and not entry['expired']]
    if len(matching) != 1:
        raise ValueError('Expected exactly one staging artifact for the verified run attempt')
    artifact_id = int(matching[0]['id'])
    try:
        with build_opener(NoRedirect()).open(api_request(f'/actions/artifacts/{artifact_id}/zip'), timeout=30):
            raise ValueError('GitHub did not redirect to artifact storage')
    except HTTPError as redirect:
        if redirect.code != 302:
            raise
        signed_url = redirect.headers['Location']
    if urlparse(signed_url).scheme != 'https':
        raise ValueError('Expected HTTPS artifact storage')
    # The signed URL needs no GitHub credentials. Never forward the API token.
    with TemporaryDirectory(dir=dist.parent) as temporary:
        archive = Path(temporary) / 'dist.zip'
        with urlopen(signed_url, timeout=60) as response, archive.open('wb') as target:
            remaining = MAX_DIST_SIZE
            for chunk in iter(lambda: response.read(1024 * 1024), b''):
                remaining -= len(chunk)
                if remaining < 0:
                    raise ValueError('Staging archive is too large')
                target.write(chunk)
        extract_dist(archive, dist)


def write_outputs(outputs):
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
        for name, value in outputs.items():
            output.write(f'{name}={value}\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('plan')
    check = commands.add_parser('check')
    check.add_argument('--action', required=True)
    check.add_argument('--branch', required=True)
    check.add_argument('--sha', required=True)
    download = commands.add_parser('download')
    download.add_argument('--run-id', required=True)
    download.add_argument('--artifact', required=True)
    download.add_argument('--dist', type=Path, required=True)
    download.add_argument('--branch', required=True)
    download.add_argument('--sha', required=True)
    args = parser.parse_args()
    if args.command == 'plan':
        with open(os.environ['GITHUB_EVENT_PATH'], encoding='utf-8') as payload:
            event = json.load(payload)
        event_name = os.environ['GITHUB_EVENT_NAME']
        if event_name == 'push':
            updates = plan_main_push(event)
        else:
            plan = plan_event(event_name, event)
            updates = [plan] if plan else []
            if plan and plan['source'] == 'manual':
                write_outputs({key: plan[key] for key in ('branch', 'sha', 'source', 'artifact')})
        if updates:
            write_outputs({'updates': json.dumps(updates)})
    elif args.command == 'check':
        confirmed = eligible(args.action, args.branch, args.sha)
        write_outputs({'eligible': str(confirmed).lower()})
        if not confirmed:
            print('Skipping staging update because the branch changed or was already merged.')
    else:
        download_dist(args.run_id, args.artifact, args.dist)
        version = json.loads((args.dist / 'staging-version.json').read_text(encoding='utf-8'))
        server = os.environ['GITHUB_SERVER_URL']
        repo = os.environ['GITHUB_REPOSITORY']
        run_url = f'{server}/{repo}/actions/runs/{args.run_id}'
        if version != {'sha': args.sha, 'branch': args.branch, 'run_url': run_url}:
            raise ValueError('Staging version does not match the selected revision and build run')


if __name__ == '__main__':
    main()
