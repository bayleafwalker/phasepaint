"""Drive the compiled desktop loop without sleeping or opening a display."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zlib

ROOT = Path(__file__).resolve().parent
NS = 10**9


def build(path):
    shutil.copytree(ROOT / 'src', path / 'src')
    shutil.copy(ROOT / 'platform.c', path)
    shutil.copy(ROOT / 'wallpaper.h', path)
    for header in ('package-internal.h', 'strings-json.h'):
        shutil.copy(ROOT.parent / 'sdk/native' / header, path)
    shutil.copy(ROOT / 'pacing-test.c', path)
    (path / 'package.blood').write_text((ROOT / 'package.blood').read_text().replace(
        '"platform.c", "wallpaper.c", "layer-shell.c"', '"pacing-test.c"').replace('"wayland-client", ', ''))
    with (path / 'src/phasepaint.blood').open('ab') as player:
        for part in sorted((ROOT / 'life').glob('*.blood')):
            player.write(part.read_bytes())
    subprocess.run(['blood', 'build', '--release', '-o', 'player'], cwd=path, check=True)


def check(path, pack, hz, journal=False):
    shutil.copy(pack, path / 'demo.qfp.gz')
    env = dict(os.environ, PP_PACK_DIR=str(path), PP_STATS='1', PP_EVENT_LOG='')
    if journal:
        env['PP_EVENT_LOG'] = str(path / 'actual.log')

    def run(*args, script=b''):
        return subprocess.check_output([path / 'player', *map(str, args)], input=script,
                                       env=env, timeout=30)

    # Event time, SDL action, visibility, expected active nanoseconds.
    step = (NS + hz - 1) // hz
    events = [(1, 6, 1, 1), (step-1, 8, 1, step-1), (step, 0, 1, step),
              (NS, 0, 1, NS), (NS+1, 2, 1, None), (6*NS, 6, 1, None),
              (7*NS, 2, 1, 0), (7*NS+step, 0, 1, step), (8*NS, 0, 0, None),
              (50*NS, 6, 1, 0), (51*NS, 0, 1, NS)]
    for extra in (384, 769):
        elapsed = NS + (extra*NS+hz-1)//hz
        events.append((50*NS+elapsed, 0, 1, elapsed))
    if journal:
        events.extend([(76*NS, 0, 1, 26*NS)] * 3)
    else:
        events.append((10**18+50*NS, 0, 1, 10**18))
    script = ''.join(f'{t} {e} {v}\n' for t, e, v, _ in events).encode()
    got = run('--stress', 'demo', hz, 100, script=script).decode().splitlines()
    expected = []
    tick = base = 0
    for t, e, v, elapsed in [(0, 6, 1, 0), *events]:
        if elapsed is None or elapsed == 0:
            base = tick
        target = base if elapsed is None else base + elapsed * hz // NS
        prior = tick
        tick = min(target, prior + 1024) if journal else target
        if v and (tick != prior or e in (6, 8)):
            crc = zlib.crc32(run('--seek', 'demo', tick))
            expected.append(f'draw {tick} {0 if elapsed is None else hz} {crc}')
        wait = -1
        if elapsed is not None:
            deadline = ((tick-base+1)*NS + hz-1)//hz
            wait = max(0, (deadline-elapsed+999999)//1000000)
        expected.append(f'wait {wait}')
    if got != expected:
        raise AssertionError((pack.name, hz, got, expected))
    if journal:
        env['PP_EVENT_LOG'] = str(path / 'expected.log')
        run('--deliver', 'demo', tick+1)
        actual = (path / 'actual.log').read_bytes()
        if not actual or actual != (path / 'expected.log').read_bytes():
            raise AssertionError('Skipped or reordered journal entries')
    print(pack.name, hz, 'Hz passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        build(path)
        for rate in (12, 60, 144, 351, 1000):
            check(path, ROOT / 'packs/demo.qfp.gz', rate)
        ferry = ROOT.parent / 'experiments/living/ferry/last-ferry.qfp.gz'
        check(path, ferry, 144, True)
        from holds import verify
        verify(path, ferry)
