"""Generate one-hop rdiff updates; keep only one historical APK on disk."""
import collections
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys
import tempfile
import zipfile
import zlib

PROXY = 'https://ghproxy.io/'
LIMIT = 2**31
NAME = re.compile(r'(.*?([1-9][0-9]{9})\.apk)(?:\.part(\d\d))?')


def stamp(path, time):
    with zipfile.ZipFile(path, 'a') as z:
        if 'lyi_buildtime' in z.namelist():
            raise ValueError('duplicate build marker')
        z.writestr('lyi_buildtime', time.encode('ascii'), zipfile.ZIP_DEFLATED)


def valid(path, time):
    try:
        with zipfile.ZipFile(path) as z:
            return (z.namelist().count('lyi_buildtime') == 1 and
                    z.getinfo('lyi_buildtime').file_size == len(time) and
                    z.read('lyi_buildtime') == time.encode('ascii'))
    except (zipfile.BadZipFile, RuntimeError, EOFError, ValueError, zlib.error):
        return False


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def pages(endpoint):
    raw = sp.check_output(['gh', 'api', '--paginate', '--slurp', endpoint + '?per_page=100'])
    for page in json.loads(raw):
        yield from page


def groups(assets):
    files = collections.defaultdict(dict)
    for asset in assets:
        m = NAME.fullmatch(asset['name'])
        if m and asset['state'] == 'uploaded':
            files[m[1], m[2]][m[3]] = asset
    for (name, time), parts in files.items():
        if None in parts:
            yield name, time, [parts[None]]
        elif sorted(parts) == [f'{i:02}' for i in range(len(parts))]:
            yield name, time, [parts[k] for k in sorted(parts)]


def download(parts, dest):
    with dest.open('wb') as f:
        for part in parts:
            start = f.tell()
            sp.run(['gh', 'api', '-H', 'Accept: application/octet-stream',
                    f'repos/{{owner}}/{{repo}}/releases/assets/{part["id"]}'], stdout=f, check=True)
            if f.tell() - start != part['size']:
                raise IOError('incomplete release asset')


def delta(old, new, out):
    sig = out.with_suffix('.sig')
    sp.run(['rdiff', '-f', '-b', '2048', 'signature', old, sig], check=True)
    with sp.Popen(['rdiff', 'delta', sig, new], stdout=sp.PIPE) as proc:
        with gzip.open(out, 'wb', compresslevel=6) as stream:
            shutil.copyfileobj(proc.stdout, stream, 1024**2)
        if proc.wait():
            raise RuntimeError('rdiff failed')
    # Validate the compressed asset itself without saving a second copy of the APK.
    with sp.Popen(['gzip', '-dc', out], stdout=sp.PIPE) as unpack:
        with sp.Popen(['rdiff', 'patch', old], stdin=unpack.stdout, stdout=sp.PIPE) as proc:
            unpack.stdout.close()
            digest = hashlib.file_digest(proc.stdout, 'sha256').hexdigest()
            if proc.wait() or unpack.wait():
                raise RuntimeError('round trip failed')
            return digest


def publish(new, latest):
    repo = os.environ['GITHUB_REPOSITORY']
    tag = os.environ['CLIENT_TAG']
    base = f'repos/{repo}/releases'
    releases = list(pages(base))
    target = next(r for r in releases if r['tag_name'] == tag)
    def assets(release):
        return pages(f"{base}/{release['id']}/assets")
    parts = next(p for n, t, p in groups(assets(target)) if n == new.name and t == latest)
    if not valid(new, latest) or sum(p['size'] for p in parts) != new.stat().st_size:
        raise ValueError('invalid target')
    digest = sha(new)
    rows = {latest: ' '.join([latest, str(len(parts)), *(PROXY + p['browser_download_url'] for p in parts), digest])}
    with tempfile.TemporaryDirectory() as tmp:
        old = Path(tmp) / 'old.apk'
        for release in releases:
            if release['draft'] or release['id'] == target['id']:
                continue
            for _, time, files in groups(assets(release)):
                if time >= latest or time in rows:
                    continue
                download(files, old)
                if not valid(old, time):
                    print('::warning::Invalid historical APK:', time)
                    continue
                patch = Path(tmp) / f'{time}-{latest}.rdiff.gz'
                if delta(old, new, patch) != digest:
                    raise ValueError('delta SHA-256 mismatch')
                if patch.stat().st_size < min(LIMIT, new.stat().st_size):
                    sp.run(['gh', 'release', 'upload', tag, patch, '--repo', repo], check=True)
                    url = f'{PROXY}https://github.com/{repo}/releases/download/{tag}/{patch.name}'
                    rows[time] = f'{time} {url} {sha(patch)}'
                else:
                    print('::warning::Use full download for', time)
                patch.unlink()
    Path('work/info').write_text(''.join(rows[t] + '\n' for t in sorted(rows, reverse=True)))


if __name__ == '__main__':
    action, filename, time = sys.argv[1:]
    if not re.fullmatch('[1-9][0-9]{9}', time):
        raise ValueError('invalid timestamp')
    path = Path(filename)
    if action == 'stamp':
        stamp(path, time)
    elif action == 'check':
        if not valid(path, time):
            sys.exit('invalid build marker')
    elif action == 'publish':
        publish(path, time)
    else:
        sys.exit('unknown action')
