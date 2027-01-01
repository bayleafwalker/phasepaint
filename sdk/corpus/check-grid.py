"""Check compact grid policy and replay using a trusted local reader."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(root, command):
    cases = json.loads((root/'grid.json').read_bytes())
    names = ['across', 'stationary', 'short-work', 'strict', 'split', 'partial',
             'short-row', 'one-pixel', 'short-output', 'overview', 'max-passes', 'short-pass']
    if [row['name'] for row in cases] != names:
        raise ValueError('missing or reordered compact case')
    for row in cases:
        name = row['name']
        if row['painting'] not in ('grid.qfp.gz', 'camera-lift.qfp.gz', 'camera-mole.qfp.gz'):
            raise ValueError('unknown compact painting')
        painting = root/row['painting']
        source = root/f'grid-{name}.pr'
        if digest(painting.read_bytes()) != row['painting256'] or digest(source.read_bytes()) != row['request256']:
            raise ValueError(f'{name}: damaged compact input')
        args = ['--grid-pixels', str(row['cells']), '--grid-strips', str(row['passes'])]
        limits = ['--spans', str(row['spans']), '--output-bytes', str(row['bytes'])]

        def run(*options, refuse=False):
            result = subprocess.run([*command, painting, *options, *args], capture_output=True,
                                    stdin=subprocess.DEVNULL, timeout=30)
            if result.returncode != (2 if refuse else 0) or (refuse and result.stdout):
                raise ValueError(f'{name} {options[0]} unexpected exit or output: {result.returncode}')
            return result

        reason = {'short-work':'spans', 'short-output':'outputBytes'}.get(name)
        if row.get('reject') != reason:
            raise ValueError(f'{name}: wrong compact refusal')
        refuse = reason is not None
        fit = run('--fit', '--from', source, *limits, refuse=refuse)
        if refuse:
            continue
        if fit.stdout.hex() != row['fit']:
            raise ValueError(f'{name}: compact fit mismatch')
        with tempfile.TemporaryDirectory() as work:
            saved = Path(work)/'fitted.pr'
            saved.write_bytes(fit.stdout)
            if name in ('strict', 'partial', 'short-row', 'one-pixel', 'short-pass'):
                run('--inspect-playback', '--from', source, refuse=True)
            result = json.loads(run('--inspect-playback', '--from', saved).stdout)
            actual = result.get('work', result)
            expected = row['work']
            if actual != expected or any(type(actual[k]) is not type(v) for k,v in expected.items()):
                raise ValueError(f'{name}: compact work mismatch')
            frame = run('--request', saved)
            if frame.stderr or len(frame.stdout) != expected['outputBytes'] or digest(frame.stdout) != row['rgba256']:
                raise ValueError(f'{name}: compact pixels mismatch')
    print('10 compact fits, work reports and frames, 5 exact-view refusals and 2 budget refusals passed')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit('supply a reader command')
    try:
        check(Path(__file__).resolve().parent, sys.argv[1:])
    except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
        sys.exit(str(exc))
