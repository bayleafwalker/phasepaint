"""Check static-only reopening against direct native draws and malformed files.

    python3 check_offline.py ORIGINAL_PRINT BUILT_HEARTH [BASELINE_HEARTH]
"""
import argparse
import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zlib

from offline import FUEL_BYTES, MIB, edition, inflate, unpack


def compare(command, cwd, reject=False):
    result = subprocess.run(command, cwd=cwd, stdin=subprocess.DEVNULL, capture_output=True)
    if reject:
        if result.returncode != 2 or result.stdout:
            raise AssertionError(('expected rejection without a frame', command, result.returncode))
        return
    if result.returncode or len(result.stdout) != 3840 * 2160 * 4:
        raise AssertionError((command, result.returncode, result.stderr[:200]))
    return hashlib.sha256(result.stdout).hexdigest()


def invalid(fn, *args):
    try:
        fn(*args)
    except (ValueError, zlib.error):
        return
    raise AssertionError('Accepted malformed ' + fn.__name__)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('build', type=Path)
    parser.add_argument('baseline', type=Path, nargs='?')
    args = parser.parse_args()
    source, build = args.source.resolve(), args.build.resolve()
    script = Path(__file__).with_name('offline.py').resolve()
    with tempfile.TemporaryDirectory() as name:
        work = Path(name)
        site = work/'media'
        site.mkdir()
        # Copy only declarative inputs. Neither the old raw programs nor any
        # website scripts, Wasm, side directories or source footage are here.
        for file in ['edition.pt', 'fuel.fc.gz', *(f'{i}.pp' for i in range(9))]:
            (site/file).write_bytes((build/'site'/file).read_bytes())
        wire = (site/'edition.pt').read_bytes()
        fuel = (site/'fuel.fc.gz').read_bytes()
        score = inflate(fuel, FUEL_BYTES)
        crc = zlib.crc32(score[:-4])
        direct = [build/'coal', source, build/'fuel.bin']
        export = [sys.executable, '-I', '-B', script, 'media', build/'coal']
        prefix = f'#v1.{crc:08x}.'
        defaults = ['0', '617', '287999', '396000', '450000', '648000']
        requests = defaults + [prefix + value for value in [
            '617,-,100,100,100,100', '648000,0,45,63,12,100',
            '345678,4350,25,90,54,0', '0,10800,0,0,0,0']]
        hashes = {}
        for request in requests:
            ref = compare([*direct, request], work)
            if args.baseline and request in defaults:
                old = args.baseline.resolve()
                if compare([old/'coal', source, old/'fuel.bin', request], work) != ref:
                    raise AssertionError('Changed default rendering at ' + request)
            if compare([*export, request], work) != ref:
                raise AssertionError('Transport mismatch at ' + request)
            hashes[request] = ref
        if hashes['617'] != hashes[requests[6]] or len(set(hashes.values())) < 8:
            raise AssertionError('Default controls or variation mismatch')
        for bad in ['648001', prefix+'2,10801,100,100,100,0',
                    prefix+'1,-,101,0,0,0', f'#v1.{crc^1:08x}.2,-,10,20,30,40']:
            compare([*export, bad], work, True)

        plate = (site/'0.pp').read_bytes()
        size, packed = edition(wire)[0]
        invalid(unpack, plate, size-4, packed)
        invalid(unpack, plate, size+4, packed)
        for offset in (0, 20, 28, 36, 44, -1):
            wrong = bytearray(plate)
            wrong[offset] ^= 1
            invalid(unpack, wrong, size, zlib.crc32(wrong))
        invalid(inflate, fuel + fuel, FUEL_BYTES)
        invalid(inflate, fuel[:-1], FUEL_BYTES)
        invalid(inflate, fuel, FUEL_BYTES-1)
        over = bytearray(wire)
        for i in range(9):
            struct.pack_into('<I', over, 16+12*i, 12*MIB)
        struct.pack_into('<I', over, 124, zlib.crc32(over[:124]))
        invalid(edition, over)

        for file, bad in [('0.pp', (site/'1.pp').read_bytes()),
                          ('edition.pt', wire[:-1]), ('fuel.fc.gz', fuel + fuel)]:
            path = site/file
            original = path.read_bytes()
            path.write_bytes(bad)
            compare([*export, '0'], work, True)
            path.write_bytes(original)

        # A consistent outer package with an incorrect expanded CRC must
        # still fail in Blood's native host after LFD1 expansion.
        altered = bytearray(wire)
        altered[20] ^= 1
        struct.pack_into('<I', altered, 124, zlib.crc32(altered[:124]))
        changed = b'FC01' + altered + score[132:-4]
        (site/'edition.pt').write_bytes(altered)
        (site/'fuel.fc.gz').write_bytes(zlib.compress(changed + struct.pack('<I', zlib.crc32(changed)), wbits=31))
        compare([*export, '0'], work, True)
        print(f'{len(requests)} fresh static exports matched, 20 invalid inputs rejected')
        if args.baseline:
            print('Six unedited frames matched the baseline player')


if __name__ == '__main__':
    main()
