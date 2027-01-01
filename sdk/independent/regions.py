"""Reconstruct a PN01 view from a seekable PI01 or PS01 file using bounded reads."""
import argparse
import json
import struct
import sys
import zlib

from lfb1 import require
from panorama import Panorama, number, sequence
import request

LIMIT = 8 << 20


def compact(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()


def section(data, size, checksum):
    require(zlib.crc32(data) == checksum, 'damaged section')
    try:
        if data.startswith(b'\x1f\x8b'):
            stream = zlib.decompressobj(31)
            data = stream.decompress(data, size + 1)
            require(stream.eof and not stream.unused_data, 'invalid gzip member')
        require(len(data) == size, 'wrong section length')
        value = json.loads(data.decode())
        require(compact(value) == data, 'noncanonical section')
        return value
    except (RecursionError, zlib.error) as exc:
        raise ValueError('invalid section') from exc


def intersects(box, crop, mirror):
    side, left, top, right, bottom = box
    x, y, w, h = crop
    if right > x and bottom > y and left < x+w and top < y+h:
        return True
    if side == 8 or mirror is None or y+h <= mirror[0]:
        return False
    line, _, amplitude, _ = mirror
    margin = (3*amplitude+1)//2
    return (right > x-margin and left < x+w+margin
            and bottom > 2*line-y-h and top < 2*line-max(line, y))


def bounds(points):
    return [op(points[i::2]) for op in (min, max) for i in (0, 1)]


def covered(rectangles, crop):
    x, y, w, h = crop
    # Split at every x endpoint and check a continuous y interval.
    intervals = sorted((b, b+ch, a, a+cw) for a,b,cw,ch in rectangles)
    edges = {x, x+w}
    for _, _, left, right in intervals:
        edges.update(i for i in (left, right) if x < i < x+w)
    for column in sorted(edges)[:-1]:
        end = y
        for top, bottom, left, right in intervals:
            if left <= column < right and top <= end:
                end = max(end, bottom)
        if end < y+h:
            return False
    return True


def reconstruct(source, crop, max_read=LIMIT+2064):
    length = source.seek(0, 2)
    number(length, 16, LIMIT+2064)
    number(max_read, 16, LIMIT+2064)

    def fetch(at, count):
        source.seek(at)
        data = source.read(count)
        require(len(data) == count, 'short read')
        return data

    magic, stored, decoded, crc = struct.unpack('<4sIII', fetch(0, 16))
    prefix, logical, rectangles = 0, length, []
    if magic == b'PS01':
        number(stored, 1, 128)
        logical = decoded
        prefix = 16 + 16*stored
        require(prefix+16 <= min(length, max_read), 'invalid or over-budget coverage')
        table = fetch(16, 16*stored)
        require(zlib.crc32(table) == crc, 'damaged coverage')
        rectangles = list(struct.iter_unpack('<4I', table))
        magic, stored, decoded, crc = struct.unpack('<4sIII', fetch(prefix, 16))
    number(logical, 16, LIMIT)
    offset = prefix + 16 + stored
    original = 16 + stored
    require(magic == b'PI01' and 0 < stored <= decoded <= 3 << 20
            and offset <= min(length, max_read), 'invalid or over-budget directory')
    base, groups, pages = sequence(section(fetch(prefix+16, stored), decoded, crc), 3)
    sequence(base, 9)
    sequence(base[6], 0)
    sequence(base[8], 0)
    probe = base.copy()
    probe[6], probe[8] = [], []
    for group in sequence(groups, 0, 2048):
        side, clock, phase, path = sequence(group, 4)
        number(side, 6, 8)
        require(side != 7, 'invalid side')
        probe[side].append([clock, phase, path, [[0, 0, 0, 0, 1, 1]]])
    scene = Panorama(b'PN01'+compact(probe))
    x, y, w, h = crop
    for start, span, limit in ((x, w, scene.width), (y, h, scene.height)):
        number(start, 0, limit-1)
        number(span, 1, limit-start)

    for a,b,cw,ch in rectangles:
        require(cw and ch and a+cw <= scene.width and b+ch <= scene.height, 'invalid coverage')
    require(not rectangles or covered(rectangles, crop), 'missing coverage')
    budget, expanded, selected = offset, 0, []
    for descriptor in sequence(pages, 0, 4096):
        side, l, t, r, b, stored, decoded, crc = sequence(descriptor, 8)
        for v in (l, t, r, b):
            number(v, -8000000, 8000000)
        number(side, 6, 8)
        require(side != 7 and l <= r and t <= b, 'invalid page box')
        number(decoded, 1, 512 << 10)
        number(stored, 1, decoded)
        number(crc, 0, 0xffffffff)
        original += stored
        present = not rectangles or any(intersects(descriptor[:5], rect, base[7]) for rect in rectangles)
        if intersects(descriptor[:5], crop, base[7]):
            require(present, 'missing dependency')
            selected.append((offset, descriptor))
            budget += stored
        if present:
            offset += stored
        expanded += decoded
    require(original == logical and offset == length and expanded <= LIMIT and budget <= max_read,
            'invalid size or read budget exceeded')

    orders = set()
    rows = [[] for _ in groups]
    shifts = [bounds(g[3] if g[1] >= 0 else g[3][:2]) for g in groups]
    coordinates = 0
    for at, descriptor in selected:
        stored, decoded, crc = descriptor[5:]
        boxes = []
        page = section(fetch(at, stored), decoded, crc)
        for row in sequence(page, 1, 256):
            index, order, shape = sequence(row, 3)
            number(index, 0, len(groups)-1)
            number(order, 0, 19999)
            require(groups[index][0] == descriptor[0] and order not in orders,
                    'wrong pass or duplicate ordinal')
            orders.add(order)
            sequence(shape, 6, 130)
            coordinates += len(shape)-2
            require(coordinates <= 300000, 'excess geometry')
            for v in shape:
                number(v)
            boxes.extend(a+b for a, b in zip(shifts[index], bounds(shape[2:])))
            rows[index].append((order, shape))
        require(bounds(boxes) == descriptor[1:5], 'wrong page bounds')
    for (side, clock, phase, path), items in zip(groups, rows):
        if items:
            base[side].append([clock, phase, path, [item for _, item in sorted(items)]])
    cut = b'PN01'+compact(base)
    Panorama(cut)
    return cut


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--region', required=True)
    parser.add_argument('crop', nargs=4, type=int)
    parser.add_argument('--max-read', type=int, default=LIMIT+2064)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--request')
    mode.add_argument('--covered', action='store_true', help='emit a coverage-bound PV01')
    args = parser.parse_args()
    try:
        with open(args.region, 'rb', buffering=0) as source:
            result = reconstruct(source, args.crop, args.max_read)
    except ValueError as exc:
        parser.exit(3, f'{exc}\n')
    except OSError as exc:
        parser.exit(1, f'{exc}\n')
    if args.covered:
        result = struct.pack('<4s4I', b'PV01', *args.crop) + result
    if args.request:
        try:
            edition = request.decode(result)
            record = request.read(args.request, request.MAX_REQUEST)
            require(edition.restore(record).crop == tuple(args.crop), 'wrong viewport')
            result, _ = edition.evaluate(record)
        except ValueError as exc:
            parser.error(str(exc))
        except OSError as exc:
            parser.exit(1, f'{exc}\n')
    sys.stdout.buffer.write(result)


if __name__ == '__main__':
    main()
