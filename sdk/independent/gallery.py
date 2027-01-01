"""List, render or advance a wall backup offline without extracting files."""
import argparse
from hashlib import sha256
import json
import re
from struct import Struct
import sys
import zlib

import request
from lfb1 import require, uint
from take import Take, gallery_mark

MEDIA = 64 << 20
WIRE = MEDIA + (80 << 10)
LOCAL = Struct('<4s5H3I2H')
CENTRAL = Struct('<4s6H3I5H2I')
END = Struct('<4s4H2IH')
WORD = Struct('<I')
TIME = Struct('<Q')


def headers(name, data, offset):
    shared = (10, 0, 0, 0, 33, zlib.crc32(data), len(data), len(data), len(name), 0)
    return (LOCAL.pack(b'PK\x03\x04', *shared) + name,
            CENTRAL.pack(b'PK\x01\x02', 20, *shared, 0, 0, 0, 0, offset) + name)


def unpack(wire):
    """Walk local records under fixed limits before trusting any index."""
    require(len(wire) <= WIRE, 'archive too large')
    view = memoryview(wire)
    directory = bytearray()
    cursor = 0

    def member(limit, expected=None):
        nonlocal cursor
        require(cursor + LOCAL.size <= len(view), 'short local header')
        fields = LOCAL.unpack_from(view, cursor)
        size, length = fields[7], fields[9]
        start = cursor + LOCAL.size
        end = start + length + size
        require(0 < size <= limit and 0 < length <= 71 and end <= len(view), 'member bounds')
        name = wire[start:start+length]
        require(expected is None or name == expected, 'wrong member name')
        payload = view[start+length:end]
        local, central = headers(name, payload, cursor)
        require(view[cursor:start+length] == local, 'invalid local record')
        directory.extend(central)
        cursor = end
        return name, payload

    _, position = member(18444, b'position.tg')
    require(len(position) >= 156, 'short position')
    count, = WORD.unpack_from(position, 4)
    require(1 <= count <= 128 and len(position) == 12+144*count, 'bad member count')
    pairs = {}
    originals = []
    remaining = MEDIA
    for i in range(count):
        name, painting = member(min(remaining, request.WIRE))
        require(name.startswith(b'%03d-' % i) and re.fullmatch(rb'[A-Za-z0-9._-]{1,64}\.(?:pp|rf)', name[4:]),
                'bad painting name')
        if name.endswith(b'.rf'):
            require(len(painting) == 1 and painting[0] < i, 'invalid reference')
            painting = originals[painting[0]]
            require(painting is not None and len(painting) <= remaining, 'invalid shared painting')
            originals.append(None)
        else:
            originals.append(painting)
        remaining -= len(painting)
        key = name[4:-3].decode('ascii')
        require(key not in pairs, 'duplicate member')
        _, recording = member(min(remaining, 8 << 20), name[:-2]+b'tk')
        remaining -= len(recording)
        pairs[key] = painting, recording

    total = 2*count+1
    trailer = END.pack(b'PK\x05\x06', 0, 0, total, total, len(directory), cursor, 0)
    require(view[cursor:] == directory+trailer, 'invalid directory or trailing data')
    return bytes(position), pairs, cursor


def advance(wire, position, directory, elapsed):
    # All lengths and offsets stay fixed. Only the first member changes.
    updated = bytearray(position)
    for start in range(104, len(updated)-4, 144):
        us, = TIME.unpack_from(updated, start+4)
        TIME.pack_into(updated, start+4, min(2**64-1, us+elapsed))
        WORD.pack_into(updated, start+44, zlib.crc32(updated[start:start+44]))
    WORD.pack_into(updated, len(updated)-4, zlib.crc32(updated[:-4]))
    local, central = headers(b'position.tg', updated, 0)
    out = sys.stdout.buffer
    out.write(local)
    out.write(updated)
    out.write(memoryview(wire)[len(local)+len(updated):directory])
    out.write(central)
    out.write(memoryview(wire)[directory+len(central):])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backup')
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument('--render', metavar='KEY', help='write raw RGBA to stdout and events to stderr')
    actions.add_argument('--advance', type=int, metavar='US', help='write advanced ZIP to stdout')
    args = parser.parse_args()
    if args.advance is not None and not uint(args.advance, 64):
        parser.error('elapsed microseconds must fit u64')
    with open(args.backup, 'rb') as f:
        wire = f.read(WIRE+1)
    position, pairs, directory = unpack(wire)
    listing = []
    selected = None
    for key, (painting, recording) in pairs.items():
        mark = gallery_mark(position, key, painting)
        require(sha256(recording).digest() == mark[12:44], 'recording changed')
        scene = request.decode(bytes(painting))
        take = Take(scene, bytes(recording))
        us = take.restore(mark)
        record = take.record(us)
        listing.append(dict(key=key, timeUs=str(us), size=scene.restore(record).size))
        if key == args.render:
            selected = scene.evaluate(record)
        del take, scene
    if args.render is not None:
        require(selected is not None, 'missing recording')
        rgba, events = selected
        sys.stdout.buffer.write(rgba)
        for event in events:
            print(event, file=sys.stderr)
    elif args.advance is not None:
        advance(wire, position, directory, args.advance)
    else:
        print(json.dumps(listing))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))
