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

from offline import FUEL_BYTES, MIB, edition, inflate, owners, unpack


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

        # All ten legacy checks above used only the old media. A v2 request
        # binds to the three-log ownership map, loaded only for those edits.
        member = (build/'site/owners.gz').read_bytes()
        raw = owners(member, score)
        if raw != (build/'owners.bin').read_bytes() or set(raw[8:-4]) != {0, 1, 2, 3}:
            raise AssertionError('The delivered map must contain all three authored logs')
        parent = zlib.crc32(raw[:-4])
        version = f'#v2.{parent:08x}.'
        edits = [version + '345678,4350,25,90,54,0,100,100,100,100,100,100,100,100,100',
                 version + '300000,-,100,100,100,100,0,0,0,100,100,100,100,100,100',
                 version + '360000,6120,100,100,100,65,90,80,70,0,30,20,10,5,0']
        compare([*export, edits[0]], work, True)
        path = site/'owners.gz'
        path.write_bytes(member)
        for request in edits:
            if compare([*export, request], work) != compare([*direct, request], work):
                raise AssertionError('Billet transport mismatch at ' + request)
        for bad in [edits[0].replace(version, f'#v2.{parent^1:08x}.'),
                    edits[0].rsplit(',', 1)[0], edits[0]+',0', edits[0][:-3]+'101']:
            compare([*export, bad], work, True)

        def altered_owner(offset, value):
            changed = bytearray(raw)
            changed[offset] = value
            struct.pack_into('<I', changed, len(changed)-4, zlib.crc32(changed[:-4]))
            return zlib.compress(changed, wbits=31)

        for bad in [member+member, member[:-1], zlib.compress(raw+bytes(1), wbits=31),
                    zlib.compress(raw[:-1]+bytes([raw[-1]^1]), wbits=31),
                    altered_owner(0, 0), altered_owner(4, raw[4]^1),
                    altered_owner(raw.index(b'\x01', 8, len(raw)-4), 4),
                    altered_owner(raw.index(b'\x00', 8, len(raw)-4), 1)]:
            invalid(owners, bad, score)
        path.write_bytes(member+member)
        compare([*export, edits[0]], work, True)
        if compare([*export, '617'], work) != hashes['617']:
            raise AssertionError('Optional owner damage affected a legacy request')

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
        print(f'{len(requests)+len(edits)} fresh static exports matched, 34 invalid inputs rejected')
        if args.baseline:
            print('Six unedited frames matched the baseline player')


if __name__ == '__main__':
    main()
