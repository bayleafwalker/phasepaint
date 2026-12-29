"""Compare the native ember field to an independent integer reconstruction.

    python3 light_check.py ORIGINAL_PRINT BUILT_HEARTH

The test reads the two artist maps directly. It never uses the renderer to
choose a sample, resolve a collision, distribute light or grade the field.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile
import zlib

import numpy as np

H, W = 540, 960
FULL = (100,) * 9


def reference(fuel, owners, age, drop=100, ember=100, glow=100, logs=FULL):
    y, x = np.nonzero(fuel[0])
    life, distance, fracture = fuel[:3, y, x].astype(np.int64)
    life *= 48
    fracture *= 48
    # Owner zero participates in occlusion, but does not emit local light.
    local = np.array([100, 0, 0, *logs], dtype=np.int64).reshape(4, 3)
    descent, core, bounce = local[owners[y, x]].T
    travel = distance * 4 * drop * descent // 10000
    elapsed = np.where(fracture > 0, np.clip(age - fracture, 0, 45), 0)
    offset = travel * elapsed**2 // (45**2)
    target = y + (offset + 2) // 4
    peak = np.where(age < life, np.maximum(0, age + 1050 - life) * 160 // 1050,
                    np.maximum(0, life + 1800 - age) * 160 // 1800)
    strength = peak * ember * core * glow * bounce // 100000000

    # Ascending source rows and first hit implement the same foreground
    # rule as painting from bottom to top, including a dark final occupant.
    visible = target < H
    addresses, first = np.unique((target * W + x)[visible], return_index=True)
    field = np.zeros((H, W), dtype=np.int64)
    field.flat[addresses] = strength[visible][first]
    for axis in (1, 0, 1, 0):
        halo = [(0, 0), (0, 0)]
        halo[axis] = (16, 16)
        windows = np.lib.stride_tricks.sliding_window_view(np.pad(field, halo), 33, axis=axis)
        field = windows.sum(axis=-1) // 33
    return field


def crc(data):
    return zlib.crc32(data).to_bytes(4, 'little')


def maps(directory):
    fuel = (directory / 'fuel.bin').read_bytes()
    owners = (directory / 'owners.bin').read_bytes()
    if (fuel[:4] != b'FC01' or crc(fuel[:-4]) != fuel[-4:] or
            owners[:8] != b'OW01' + fuel[-4:] or crc(owners[:-4]) != owners[-4:]):
        raise AssertionError('Mismatched or damaged FC01/OW01')
    planes = np.frombuffer(fuel[132:-4], 'u1').reshape(4, H, W)
    ids = np.frombuffer(owners[8:-4], 'u1').reshape(H, W)
    return planes, ids, f'#v2.{zlib.crc32(owners[:-4]):08x}.'


def run(cli, source, directory):
    fuel, ids, prefix = maps(directory)
    command = [cli, source, directory / 'fuel.bin']

    def check(age, drop=100, ember=100, glow=100, logs=FULL, follow=False):
        sample = min(648000, age * 60 + 59) if follow else 345678
        request = prefix + ','.join(map(str, [sample, '-' if follow else age,
                                               drop, ember, glow, 100, *logs]))
        result = subprocess.run([*command, request, '--light'], capture_output=True, check=True)
        actual = np.frombuffer(result.stdout, '<u4').reshape(H, W)
        expected = reference(fuel, ids, age, drop, ember, glow, logs)
        np.testing.assert_array_equal(actual, expected, err_msg=request)
        return actual

    return check, command, prefix


def reject(command, request):
    result = subprocess.run([*command, request, '--light'], capture_output=True)
    if result.returncode != 2 or result.stdout:
        raise AssertionError(f'Expected rejection without a partial field for {request}')


def crossing(cli, source):
    # A cold foreground segment falls over a hot one. The second hot
    # segment at bottom right leaves the picture entirely.
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        planes = np.zeros((4, H, W), dtype='u1')
        ids = np.zeros((H, W), dtype='u1')
        for owner, row, col, distance in [(1, 6, 0, 96), (2, 102, 0, 0), (3, 460, 880, 96)]:
            region = np.s_[row:row+80, col:col+80]
            ids[region] = owner
            planes[0][region] = 100
            planes[1][region] = distance
            planes[2][region] = 99
        raw = b'FC01' + (source / 'edition.pt').read_bytes() + planes.tobytes()
        (work / 'fuel.bin').write_bytes(raw + crc(raw))
        owner = b'OW01' + crc(raw) + ids.tobytes()
        (work / 'owners.bin').write_bytes(owner + crc(owner))
        check, command, _ = run(cli, source, work)
        dark = (100, 100, 0, *FULL[3:])
        before = check(4752, logs=dark)
        during = check(4780, logs=dark)
        after = check(4800, logs=dark)
        if not (before[142, 40] == 152 and before[-1, -1] > 0 and
                0 < during.sum() < before.sum() and not after.any()):
            raise AssertionError('Fall must occlude the first source and remove the second')

        # Bypass the offline host and present checksum-correct, semantically
        # invalid maps directly to Blood. No field may escape on failure.
        for cell, value in [(0, 4), (0, 1), (6*W, 0)]:
            altered = bytearray(owner)
            altered[8 + cell] = value
            (work / 'owners.bin').write_bytes(altered + crc(altered))
            prefix = f'#v2.{zlib.crc32(altered):08x}.'
            reject(command, prefix + '1,4780,100,100,100,100' + ',100' * 9)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('build', type=Path)
    args = parser.parse_args()
    cli = args.build / 'coal'
    check, command, prefix = run(cli, args.source, args.build)
    planes, ids, _ = maps(args.build)
    for age in (0, 10800):
        if check(age, follow=True).any():
            raise AssertionError('Unexpected light at the endpoint')
    for owner in (1, 2, 3):
        # A highly populated fracture boundary from that log's actual map.
        when = int(np.bincount(planes[2][ids == owner]).argmax()) * 48
        isolate = tuple(v for i in (1, 2, 3) for v in (100, 100, 100 if i == owner else 0))
        for delta in (-1, 0, 1, 22, 44, 45, 46):
            check(when + delta, logs=isolate)
        shifted = check(when + 45, logs=isolate, follow=True)
        held = check(when + 45, drop=0, logs=isolate)
        if not shifted.any() or np.array_equal(shifted, held):
            raise AssertionError(f'No detectable movement for log {owner}')
        print(f'Log {owner} at {when}s, {(shifted != held).sum()} cells respond to descent')

    check(6061, 87, 74, 91, (12, 67, 45, 53, 89, 92, 0, 98, 100))
    if check(6100, glow=0).any() or check(6100, ember=0).any():
        raise AssertionError('Master controls left reflected light behind')
    valid = prefix + '1,-,100,100,100,100' + ',100' * 9
    for bad in (valid[:-4], valid + ',0', valid[:-3] + '101',
                valid[:-3] + '-1', valid.replace('1,-,', '1,10801,'),
                valid.replace(prefix, '#v2.ffffffff.' if prefix != '#v2.ffffffff.' else '#v2.00000000.')):
        reject(command, bad)
    crossing(cli, args.source)
    print('35 complete fields matched, including edge clipping and occlusion. Six bad requests and three invalid owner maps rejected.')


if __name__ == '__main__':
    main()
