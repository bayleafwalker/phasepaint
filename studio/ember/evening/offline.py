"""Render one Last Coal bookmark to raw 3840 × 2160 RGBA8 on stdout.

    python3 offline.py SITE COAL BOOKMARK > frame.rgba

SITE contains the static edition. COAL is a separately supplied, trusted
native player. No scripts or binaries from the painting are executed.
"""
import argparse
import sys
import json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'sdk' / 'bindings'))
from named import compact

import re
import struct
import subprocess
import tempfile
import zlib

MIB = 1 << 20
FUEL_BYTES = 136 + 960 * 540 * 4
CELLS = 960 * 540
OWNER_BYTES = 12 + CELLS
CLOCKS = ['wick', 'torch', 'heart', 'tongue', 'sparks']


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def read(path, limit):
    with path.open('rb') as src:
        data = src.read(limit + 1)
    require(0 < len(data) <= limit, f'Invalid size for {path.name}')
    return data


def inflate(data, size):
    decoder = zlib.decompressobj(31)
    raw = decoder.decompress(data, size + 1)
    require(len(raw) == size and decoder.eof and not decoder.unused_data,
            'Expected one exact-length gzip member')
    return raw


def edition(wire):
    require(len(wire) == 128 and wire[:16] == b'PT01' + bytes(12), 'Invalid hearth edition')
    words = struct.unpack('<32I', wire)
    require(zlib.crc32(wire[:124]) == words[-1], 'Edition checksum')
    sizes = words[4:31:3]
    require(all(32 <= n <= 32*MIB and n % 4 == 0 for n in sizes), 'Plate size')
    require(sum(sizes) <= 96*MIB, 'Hearth budget exceeded')
    return list(zip(sizes, words[6:31:3]))


def unpack(data, size, packed):
    require(zlib.crc32(data) == packed, 'Mixed plate')
    require(len(data) >= 48 and struct.unpack_from('<4sIII', data) == (b'PP01', len(data), 2, 0),
            'Invalid package')
    start = 48
    for i, tag in enumerate((b'META', b'DATA')):
        name, offset, length, checksum = struct.unpack_from('<4sIII', data, 16 + 16*i)
        require(name == tag and offset == start and 0 < length <= len(data)-start and
                (i or length <= 8192), 'Invalid package directory')
        start += length
        section = memoryview(data)[offset:start]
        require(zlib.crc32(section) == checksum, 'Section checksum')
        if not i:
            meta = json.loads(bytes(section).decode('utf-8'))
            require(isinstance(meta, dict) and meta.keys() <= {'title', 'clocks'} and
                    meta.get('clocks') == CLOCKS, 'Unexpected clock bindings')
            title = meta.get('title', '')
            require(isinstance(title, str) and len(title.encode('utf-16-le')) <= 512 and
                    not re.search(r'[\x00-\x1f\x7f]', title), 'Invalid title')
    require(start == len(data), 'Trailing package bytes')
    raw = inflate(section, size)
    require(struct.unpack_from('<4sIIII', raw) == (b'LFD1', 1280, 720, 60, 5),
            'Unexpected hearth program')
    return raw


def owners(data, fuel):
    raw = inflate(data, OWNER_BYTES)
    require(raw[:8] == b'OW01' + fuel[-4:], 'Owners belong to another fuel map')
    require(zlib.crc32(raw[:-4]) == int.from_bytes(raw[-4:], 'little'), 'Owner checksum')
    # A billet may lack downward travel, but always has a fracture time.
    cells = raw[8:-4]
    require(max(cells) <= 3, 'Invalid billet number')
    fracture = fuel[132+2*CELLS:132+3*CELLS]
    active = bytes(1 if i else 0 for i in range(256))
    require(cells.translate(active) == fracture.translate(active), 'Owner outside timber')
    return raw


def stage(site, work, bookmark):
    wire = read(site/'edition.pt', 128)
    plates = edition(wire)
    fuel = inflate(read(site/'fuel.fc.gz', 3*MIB), FUEL_BYTES)
    require(fuel[:132] == b'FC01' + wire, 'Fuel belongs to another painting')
    require(zlib.crc32(fuel[:-4]) == int.from_bytes(fuel[-4:], 'little'), 'Fuel checksum')
    (work/'edition.pt').write_bytes(wire)
    (work/'fuel.bin').write_bytes(fuel)
    if bookmark.startswith('#v2.'):
        (work/'owners.bin').write_bytes(owners(read(site/'owners.gz', MIB), fuel))
    for i, (size, packed) in enumerate(plates):
        # The native input slot accepts either transport. Blood expands
        # LFD1 in place and verifies the expanded LFB1 CRC before drawing.
        data = read(site/f'{i}.pp', 36*MIB)
        (work/f'{i}.lfb').write_bytes(unpack(data, size, packed))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('coal', type=Path)
    parser.add_argument('bookmark', help='decimal sample, compact fragment or named link')
    args = parser.parse_args()
    try:
        args.bookmark = compact(args.bookmark, 'last-coal')
        # Keep bookmark semantics and validation in the native player.
        with tempfile.TemporaryDirectory(prefix='last-coal-') as name:
            work = Path(name)
            stage(args.site, work, args.bookmark)
            result = subprocess.run([args.coal.resolve(), work, work/'fuel.bin', args.bookmark],
                                    cwd=work, stdin=subprocess.DEVNULL)
            require(result.returncode == 0, 'Native player rejected the request')
    except (ValueError, RecursionError, zlib.error, OSError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
