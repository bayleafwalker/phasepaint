"""Measure pack bytes and local playback costs. Emit JSON, never source media."""
from hashlib import sha256
from itertools import permutations
from pathlib import Path
from statistics import median
import argparse
import gzip
import json
import os
import re
import struct
import subprocess
import tempfile
import time
import zlib

from lfd import convert, inflate

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LIVING = ROOT/'experiments/living'
MODES = ['plain', 'packed', 'small']
ORDER = list(permutations(MODES))*2
TICKS = [0, 384, 288, 0, 2**53-1, 287, 1, 288]
TICKS += [int.from_bytes(sha256(str(i).encode()).digest()[:6], 'little') for i in range(248)]
INPUT = struct.pack('<256Q', *TICKS)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def model(delta_bytes, extra_ms):
    require(delta_bytes >= 0, 'Model requires nonnegative savings')
    # One serial payload at the stated decimal megabits per second.
    return dict(crossoverMbps=round(.008*delta_bytes/extra_ms, 2) if extra_ms > 0 else None,
                savedMs={speed: round(.008*delta_bytes/speed-extra_ms, 3)
                         for speed in [1, 10, 100, 1000]})


def run(player, folder, args, data=b''):
    env = dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG='')
    start = time.perf_counter_ns()
    result = subprocess.run([player, *map(str, args)], input=data, capture_output=True,
                            timeout=30, check=True, env=env)
    return result, round((time.perf_counter_ns()-start)/1e6, 6)


def measure(player, root, name, path, river, inject):
    folder = root/name
    source = path.read_bytes()
    plain = inflate(source)
    w, h = struct.unpack_from('<II', plain, 4)
    require(plain[:4] == b'LFB1', 'Use the original LFB1 gzip')
    bench = ['--bench', 'demo']
    seek = ['--sample-stream', 'demo', len(TICKS), w//2, h//2, 1, 1]
    result = dict(sha256=sha256(plain).hexdigest(), decodedBytes=len(plain), dimensions=[w,h])
    for mode in MODES:
        content = source if mode == 'plain' else convert(source, 'pack' if mode == 'packed' else 'small')
        dest = folder/mode
        dest.mkdir(parents=True)
        pack = dest/'demo.qfp.gz'
        pack.write_bytes(content)
        row = dict(bytes=len(content), magic=inflate(content)[:4].decode(), native=[])
        if river:
            edition = dest/'river.html'
            subprocess.run(['node', ROOT/'studio/current/edition.mjs', pack, edition], timeout=30,
                           check=True, stdout=subprocess.DEVNULL)
            html = edition.read_bytes()
            row.update(offlineBytes=len(html), htmlGzip6Bytes=len(gzip.compress(html, compresslevel=6, mtime=0)))
        result[mode] = row
    expected = None
    for i, order in enumerate([ORDER[0], *ORDER]):
        for mode in order:
            request, _ = run(player, folder/mode, bench)
            times = [int(x) for x in re.findall(rb'^draw (\d+)$', request.stderr, re.M)]
            setup = re.findall(rb'^load (\d+)$', request.stderr, re.M)
            require(len(times) == 384 and len(setup) == 1, 'Unexpected bench output')
            draw, ms = run(player, folder/mode, seek, INPUT)
            if expected is None:
                expected = draw.stdout
            require(len(draw.stdout) == 4*len(TICKS) and draw.stdout == expected, 'Native seek mismatch')
            if i:
                result[mode]['native'].append([int(setup[0])/1e6, median(times)/1e6, ms])
    if inject:
        expected = bytes([expected[0]^1])+expected[1:]
    (folder/'expected').write_bytes(expected)
    return result


def summarize(scene):
    for mode in MODES:
        row = scene[mode]
        row['mediansMs'] = {}
        for runtime, fields in [('native', ['load','draw','seekBatch']),
                                ('browser', ['inflate','open','throughFirstDraw','residentSeek'])]:
            samples = row[runtime]
            require(len(samples) == len(ORDER), 'Missing trials')
            require(all(len(s) == len(fields) and all(t >= 0 for t in s) for s in samples), 'Bad timing')
            row['mediansMs'][runtime] = dict(zip(fields, map(median, zip(*samples))))
        if mode == 'plain':
            continue
        row['model'] = {}
        for runtime, ix in [('native',0),('browser',2)]:
            extra = sorted(cur[ix]-prev[ix] for cur, prev in zip(row[runtime],scene['plain'][runtime]))
            change = median(extra)
            saving = scene['plain']['bytes'] - row['bytes']
            row['model'][runtime] = dict(extraMs=round(change,5), middle10Ms=[round(extra[1],5), round(extra[-2],5)],
                                         **model(saving, change))


def main(args):
    files = {'ferry': LIVING/'ferry/last-ferry.qfp.gz',
             'mole': LIVING/'lifeblood/programs/north-mole.qfp.gz',
             'reed': LIVING/'lifeblood/programs/reed-light.qfp.gz'}
    river = {}
    if args.river:
        river = dict(zip(['compact', 'braid'], args.river))
        files.update(river)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        scenes = {name: measure(args.player, root, name, path, name in river, args.inject)
                  for name, path in files.items()}
        (root/'plan.json').write_text(json.dumps(dict(order=ORDER,ticks=TICKS,scenes=list(scenes))))
        browser = json.loads(subprocess.check_output(['node', HERE/'reader-cost.mjs', root], timeout=120))
        for name, row in scenes.items():
            for mode in MODES:
                row[mode]['browser'] = browser['results'][name][mode]
            summarize(row)
        print(json.dumps(dict(player=sha256(Path(args.player).read_bytes()).hexdigest(),
                              wasm=sha256((LIVING/'lifeblood/life.wasm').read_bytes()).hexdigest(),
                              chromium=browser['version'],zlib=zlib.ZLIB_RUNTIME_VERSION,order=ORDER,
                              seekCount=len(TICKS),scenes=scenes),separators=(',',':')))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player', default=os.getenv('PLAYER'))
    parser.add_argument('--river', type=Path, nargs=2, metavar=('COMPACT', 'BRAID'))
    parser.add_argument('--inject', action='store_true')
    options = parser.parse_args()
    if not options.player:
        parser.error('Set PLAYER or --player')
    main(options)
