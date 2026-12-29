"""Check cropped batch scrubs against fresh full-frame seeks, without a display.

Run python3 blood-native/samples.py "$PLAYER" [--bench]. Add --inject or
--reorder to prove that a changed channel or a shuffled response is caught.
"""

import argparse
import gzip
import json
import os
from pathlib import Path
import statistics
import struct
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
LIVING = HERE.parent / 'experiments/living'
WIDTH, HEIGHT = 1720, 720
LAST = (1 << 53) - 1
TICKS = [0, 288, 288, 1, 0, 383, 384, 769, 2**32+1, 2**32, LAST, LAST-1, 287, 288, 0]
FIXTURES = [
    ('LFB1', LIVING / 'ferry/last-ferry.qfp.gz', 160, 80, (31, 23, 97, 49)),
    ('QFP1', LIVING / 'lifeblood/packs/north-mole.qfp.gz', WIDTH, HEIGHT, (1, 7, 95, 41)),
    ('QFP2', HERE / 'packs/demo.qfp.gz', WIDTH, HEIGHT, (507, 107, 745, 402)),
]


def encode(ticks):
    return struct.pack(f'<{len(ticks)}Q', *ticks)


def crop(frame, rect):
    if len(frame) != WIDTH*HEIGHT*4:
        raise AssertionError('Invalid --seek canvas length')
    x, y, w, h = rect
    return b''.join(frame[4*(r*WIDTH+x):4*(r*WIDTH+x+w)] for r in range(y, y+h))


def compare(label, ticks, rect, got, expected):
    size = 4*rect[2]*rect[3]
    if len(got) != size*len(ticks) or len(expected) != len(got):
        raise AssertionError(f'{label} unexpected response length {len(got)}')
    if got != expected:
        first = next(i for i, (x, y) in enumerate(zip(got, expected)) if x != y)
        i, pos = divmod(first, size)
        y, x = divmod(pos//4, rect[2])
        raise AssertionError(f'{label} record {i} tick {ticks[i]} pixel '
                             f'({x+rect[0]}, {y+rect[1]}) channel {pos%4} differs')


def invalid(width, height):
    ok = [2, 0, 0, 1, 1]
    pair = encode([1, 288])
    for count in (0, -1, 65537, 'x', 2**64):
        yield [count, *ok[1:]], b''
    for item in (ok[:-1], [*ok, 0]):
        yield item, pair
    for rect in [(0, 0, 0, 1), (0, 0, 1, 0), (width, 0, 1, 1), (0, height, 1, 1),
                 (width-1, 0, 2, 1), (0, height-1, 1, 2), (-1, 0, 1, 1),
                 ('x', 0, 1, 1), (0, 'y', 1, 1), (2**64-1, 0, 1, 1),
                 (0, 0, 2**32+1, 1), (0, 1, 1, 2**64-1)]:
        yield [2, *rect], pair
    for payload in [b'', pair[:7], pair[:8], pair[:15], pair+b'!', pair+encode([0]),
                    encode([0, LAST+1]), encode([0, 2**64-1]), encode([2**53, 0])]:
        yield ok, payload


def bench(run, rect):
    # Both sides transfer exactly the same bytes and use the same commands.
    # Include process startup, gzip load, validation, drawing and stdout.
    ticks = TICKS[:10]
    args = ['--sample-stream', 'demo']
    singles = [[*args, 1, *rect] for _ in ticks]
    batch = [*args, len(ticks), *rect]
    records = [encode([t]) for t in ticks]
    stream = b''.join(records)
    expected = run(batch, stream)
    times = {'fresh': [], 'kept': []}
    for repeat in range(4):
        for mode in (['fresh', 'kept'] if repeat%2 == 0 else ['kept', 'fresh']):
            start = time.perf_counter_ns()
            if mode == 'fresh':
                result = b''.join(run(a, b) for a, b in zip(singles, records))
            else:
                result = run(batch, stream)
            elapsed = time.perf_counter_ns()-start
            compare(mode, ticks, rect, result, expected)
            times[mode].append(round(elapsed/1e6, 3))
    return {'records': len(ticks), 'crop': rect, 'outputBytes': len(expected),
            'ms': times, 'medianMs': {k: statistics.median(v) for k, v in times.items()}}


def exercise(args, folder):
    demo, journal = folder/'demo.qfp.gz', folder/'journal'
    marker = b'0'*64 + b' replay 0\n'
    journal.write_bytes(marker)
    env = dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG=str(journal))

    def run(argv, payload=b'', reject=False):
        result = subprocess.run([args.player, *map(str, argv)], input=payload, env=env,
                                capture_output=True, timeout=30)
        if journal.read_bytes() != marker:
            raise AssertionError(f'Journal changed after {argv}')
        if reject:
            if result.returncode <= 0 or result.stdout:
                raise AssertionError(f'Invalid request {argv} status={result.returncode} '
                                     f'leaked {len(result.stdout)} bytes')
        elif result.returncode:
            raise AssertionError(f'{argv} failed {result.returncode}: {result.stderr[:250]!r}')
        return result.stdout

    for magic, fixture, w, h, roi in FIXTURES:
        data = fixture.read_bytes()
        if gzip.decompress(data)[:4] != magic.encode():
            raise AssertionError('Unexpected fixture type')
        demo.write_bytes(data)
        rects = [roi, (w-25, h-25, 25, 25), (w-1, h-1, 1, 1), (0, 0, 1, 1)]
        references = {}
        for tick in dict.fromkeys(TICKS):
            frame = run(['--seek', 'demo', tick])
            references[tick] = [crop(frame, r) for r in rects]
            if tick == 288:
                full = (0, 0, w, h)
                compare(magic, [tick], full, run(['--sample-stream', 'demo', 1, *full],
                                                 encode([tick])), crop(frame, full))
        if len({frames[0] for frames in references.values()}) < 2:
            raise AssertionError(f'{magic} crop contains no motion')
        for index, rect in enumerate(rects):
            actual = run(['--sample-stream', 'demo', len(TICKS), *rect], encode(TICKS))
            expected = b''.join(references[t][index] for t in TICKS)
            if args.inject:
                actual = actual[:-1] + bytes([actual[-1] ^ 1])
            if args.reorder:
                n = rect[2]*rect[3]*4
                actual = actual[n:2*n] + actual[:n] + actual[2*n:]
            compare(magic, TICKS, rect, actual, expected)
        failures = list(invalid(w, h))
        for argv, payload in failures:
            run(['--sample-stream', 'demo', *argv], payload, True)
        if args.bench:
            print(json.dumps({magic: bench(run, roi)}))
        demo.write_bytes(data[:-5])
        run(['--sample-stream', 'demo', 2, *roi], encode([0, 288]), True)
        print(f'{magic}: {1+len(rects)*len(TICKS)} frames, {len(failures)+1} bad requests rejected')

    # Tick zero matches the last phase of the loop, but follows a different
    # actual colour in this sequence. A time-1 comparison leaves a stale pixel.
    def words(*values):
        return struct.pack(f'<{len(values)}I', *values)
    header = words(0x31504651, WIDTH, HEIGHT, 384, 1, 0)
    palette = words(*(0xff000000+i for i in range(16)))
    track = words(1, 16, 1, 0, 0) + palette + words(0, 1) + bytes(382*4)
    demo.write_bytes(gzip.compress(header + words(0xff000000)*(WIDTH*HEIGHT)
                                   + track + bytes(384*4), compresslevel=1))
    jumps = [383, 1, 0, 1, 1, 0, 385, 0]
    target = b''.join(words(0xff000000 + (t % 384 == 1)) for t in jumps)
    compare('QFP1 held wrap', jumps, (0, 0, 1, 1),
            run(['--sample-stream', 'demo', len(jumps), 0, 0, 1, 1], encode(jumps)), target)

    # Exercise the largest legal vector and final-record validation without
    # generating a large image. A static one-pixel span has no clocks.
    demo.write_bytes(gzip.compress(struct.pack('<15I', 0x3142464c, 1, 1, 12, 0, 1, 0,
                                               0xff000000, 0xff442211, 64, 1, 13, 15, 0, 1)))
    batch = ['--sample-stream', 'demo', 65536, 0, 0, 1, 1]
    head = encode([0]) * 65535
    run([*batch[:2], 65537, *batch[3:]], head+encode([1, 2]), True)
    run(batch, head+encode([LAST+1]), True)
    if run(batch, head+encode([LAST])) != bytes.fromhex('112244ff')*65536:
        raise AssertionError('Failed maximum record count')
    print('65,536-record limit, atomic rejection and journal checks passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('player', nargs='?', default=os.getenv('PLAYER'))
    parser.add_argument('--bench', action='store_true')
    negative = parser.add_mutually_exclusive_group()
    negative.add_argument('--inject', action='store_true')
    negative.add_argument('--reorder', action='store_true')
    options = parser.parse_args()
    if not options.player:
        parser.error('Pass a player path or set PLAYER')
    with tempfile.TemporaryDirectory() as work:
        exercise(options, Path(work))
