"""Cross-check packed spans against the plain player and Wasm decoder."""
import argparse
from hashlib import sha256
from pathlib import Path
import gzip
import json
import os
import statistics
import struct
import subprocess
import tempfile
import time
import zlib

from lfd import convert, inflate, transform

HERE = Path(__file__).resolve().parent
LIVING = HERE.parents[1] / 'experiments/living'
TICKS = [0, 1, 287, 288, 384, 2**53-1, 0, 288, 288, 1]
INPUT = struct.pack('<10Q', *TICKS)


def malformed():
    # One two-pixel span at the start of a 2 by 2 image.
    good = struct.pack('<13I', 0x3144464c, 2, 2, 12, 0, 1, 0, 0xff000000,
                       0xff442211, 64, 1, 13, 15)
    for suffix in [b'', b'\1', b'\1\0', b'\1\3', b'\5\1', b'\2\2',
                   b'\x81\0\1', b'\x80\x80\x80\1', b'\x01\x80', b'\1\1\1']:
        yield good + suffix.rjust(8, b'\0')
    valid = good + b'\0'*6 + b'\1\2'
    for pos, value in [(0, 0), (1, 0), (2, 721), (3, 0), (4, 65), (5, 65), (6, 65),
                       (7, 0), (8, 0), (9, 0), (10, 0), (10, 385), (11, 12),
                       (12, 12), (12, 14), (12, 16), (12, 0xffffffff)]:
        yield valid[:4*pos] + struct.pack('<I', value) + valid[4*pos+4:]
    yield valid+b'\0'*4
    yield valid[:-4]


def check(args, folder):
    demo = folder/'demo.qfp.gz'
    log = folder/'journal'
    env = dict(os.environ, PP_PACK_DIR=str(folder), PP_EVENT_LOG='')
    def run(argv, data=b'', invalid=False, journal=False):
        result = subprocess.run([args.player, *map(str, argv)], input=data, capture_output=True,
                                env=env if not journal else dict(env, PP_EVENT_LOG=str(log)), timeout=20)
        if invalid:
            if result.returncode != 1 or result.stdout:
                raise AssertionError('Malformed transport accepted or crashed')
        elif result.returncode:
            raise AssertionError(result.stderr[:200])
        return result.stdout

    bad = []
    for i, raw in enumerate(malformed()):
        try:
            transform(raw, decode=True)
        except ValueError:
            pass
        else:
            raise AssertionError(f'Bad payload {i} passed Python')
        path = folder / f'bad-{i}'
        path.write_bytes(raw)
        bad.append(path)
        demo.write_bytes(gzip.compress(raw))
        run(['--seek', 'demo', 0], invalid=True)

    for raw in [b'junk', demo.read_bytes()[:-2], demo.read_bytes()+b'junk']:
        try:
            inflate(raw)
        except (ValueError, zlib.error):
            pass
        else:
            raise AssertionError('Bad gzip')
    print(f'{len(bad)} malformed streams and 3 gzip faults rejected by offline tool')
    # Empty pose, touching spans, a three-byte jump to the clipped last row
    # and a two-byte length. Verify reversed seeks across the empty pose.
    fixture = folder / 'edges.qfp.gz'
    last = 719*1720
    words = [0x3142464c, 1720, 720, 1, 1, 1, 0, 0xff000000, 2, 1, 0,
             0xff112233, 0, 2, 17, 17, 23, 0, 1, 1, 2, last, last+1720]
    fixture.write_bytes(gzip.compress(struct.pack('<23I', *words), compresslevel=6))
    fixtures = [LIVING/'ferry/last-ferry.qfp.gz', *sorted((LIVING/'lifeblood/programs').glob('*.qfp.gz')), *args.packs, fixture]
    for path in fixtures:
        raw = inflate(path.read_bytes())
        plain = gzip.compress(raw, compresslevel=6, mtime=0)
        packed = convert(plain, 'pack')
        if inflate(convert(packed, 'unpack')) != raw:
            raise AssertionError('Offline round-trip mismatch')
        source, transport = folder/'original', folder/'transport'
        source.write_bytes(raw)
        transport.write_bytes(inflate(packed))
        subprocess.run(['node', HERE/'verify.mjs', source, transport, *bad], check=True, timeout=30)
        bad = []
        w, h = struct.unpack_from('<II', raw, 4)
        if path == fixture:
            w, h = 3, 1
        cmd = ['--sample-stream', 'demo', len(TICKS), 0, 0, w, h]
        demo.write_bytes(plain)
        expected = run(cmd, INPUT)
        if len(expected)!=w*h*4*len(TICKS):
            raise AssertionError('Incomplete native output')
        if path == fixture:
            for content in [plain, packed]:
                demo.write_bytes(content)
                row = run(['--sample-stream', 'demo', 3, 0, 719, 1720, 1], struct.pack('<3Q', 1, 0, 1))
                if row != b''.join(struct.pack('<I', ink)*1720 for ink in (0xff112233, 0xff000000, 0xff112233)):
                    raise AssertionError('Last row or empty pose mismatch')
            continue
        if path.name == 'last-ferry.qfp.gz':
            run(['--deliver', 'demo', 300], journal=True)
            saved = log.read_bytes()
            if saved != (sha256(raw).hexdigest()+' east-turn 288\n').encode():
                raise AssertionError('Missing expected journal event')
            demo.write_bytes(packed)
            run(['--deliver', 'demo', 300], journal=True)
            if log.read_bytes()!=saved:
                raise AssertionError('Replay duplicated a journal event')
        times = {'plain': [], 'packed': []}
        for repeat in range(6):
            for name in (['plain','packed'] if repeat%2==0 else ['packed','plain']):
                demo.write_bytes(plain if name=='plain' else packed)
                start = time.perf_counter_ns()
                drawn = run(cmd, INPUT)
                ms = (time.perf_counter_ns()-start)/1e6
                if drawn != expected:
                    raise AssertionError(f'Native replay mismatch for {path.name}')
                times[name].append(ms)
        print(json.dumps(dict(scene=path.name if path.name!='demo.qfp.gz' else path.parent.name,
                              digest=sha256(raw).hexdigest(), bytes=len(raw), gzip=len(plain),
                              lfd=len(packed), ms={k:round(statistics.median(v),2) for k,v in times.items()})))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('packs', nargs='*', type=Path)
    parser.add_argument('--player', default=os.getenv('PLAYER'))
    args = parser.parse_args()
    if not args.player:
        parser.error('Set PLAYER to the native Blood executable')
    with tempfile.TemporaryDirectory() as work:
        check(args, Path(work))
