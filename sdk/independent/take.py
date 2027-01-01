"""TK01 timed views, TD01 dense holds and TC01 sparse clock columns."""
import argparse
import re
from hashlib import sha256
from array import array
from bisect import bisect_right
from struct import Struct
import sys
import zlib

import request
from lfb1 import Program, require, uint

HEADER = Struct('<4sII')
ROW = Struct('<QII')
TIME = Struct('<Q')
PAIR = Struct('<II')
CHANGE = Struct('<HII')
LENGTH = Struct('<I')
CRC = Struct('<I')
LIMIT = 8 << 20


class Take:
    def __init__(self, edition, wire):
        require(isinstance(wire, bytes) and 80 <= len(wire) <= LIMIT, 'invalid take length')
        tag, count, rate = HEADER.unpack_from(wire)
        program = edition.program
        require(tag in (b'TK01', b'TD01', b'TC01') and rate == (program.rate if isinstance(program, Program) else program.hz)
                and 0 < rate <= 1000000, 'wrong take or rate')
        require(0 < count <= 65536, 'invalid key count')
        require(zlib.crc32(memoryview(wire)[:-4]) == CRC.unpack(wire[-4:])[0], 'damaged take')
        self.digest = sha256(wire).digest()
        self.edition = edition
        self.rate = rate
        self.template = None
        self.columns = None
        if tag in (b'TD01', b'TC01'):
            self._fixed(wire, count, tag == b'TC01')
            return
        require(16 + 64 * count <= len(wire), 'invalid key count')
        pos = HEADER.size + count * ROW.size
        rows = list(ROW.iter_unpack(wire[HEADER.size:pos]))
        self.times = []
        self.keys = []
        for i, (us, offset, anchor) in enumerate(rows):
            require(offset == pos and (us == 0 if i == 0 else us > self.times[-1]), 'invalid index')
            pos = rows[i+1][1] if i+1 < count else len(wire)-4
            require(offset+48 <= pos <= len(wire)-4, 'invalid record span')
            q = edition.restore(wire[offset:pos])
            if anchor == i:
                start, base = us, q.sample
            else:
                require(i > 0 and anchor == rows[i-1][2], 'invalid anchor')
                require(q.sample == self.sample(base, us-start), 'discontinuous time')
            self.times.append(us)
            self.keys.append((start, base, q))

    def _fixed(self, wire, count, sparse):
        length, = LENGTH.unpack_from(wire, HEADER.size)
        start = HEADER.size + LENGTH.size
        require(length <= request.MAX_REQUEST and start + length <= len(wire)-4, 'invalid template length')
        self.template = self.edition.restore(wire[start:start+length])
        clocks = len(self.template.holds)
        require(1 <= clocks <= 64, 'invalid held clock count')
        self.stride = TIME.size if sparse else TIME.size + clocks*PAIR.size
        self.rows = memoryview(wire)[start+length:-4]
        end = (count-1)*self.stride
        if sparse:
            data = end + clocks*LENGTH.size
            require(len(self.rows) >= data, 'truncated clock directory')
            self.columns = []
            pos = data
            for total, in LENGTH.iter_unpack(self.rows[end:data]):
                stop = data + total*CHANGE.size
                require(pos <= stop <= len(self.rows), 'invalid clock directory')
                column = self.rows[pos:stop]
                previous = 0
                for key, n, d in CHANGE.iter_unpack(column):
                    require(previous < key < count and n < d, 'invalid clock change')
                    previous = key
                self.columns.append(column)
                pos = stop
            require(pos == len(self.rows), 'trailing clock changes')
        else:
            require(len(self.rows) == end, 'invalid dense table length')
        self.times = array('Q', [0])
        for offset in range(0, end, self.stride):
            us, = TIME.unpack_from(self.rows, offset)
            require(us > self.times[-1], 'invalid key timestamp')
            self.times.append(us)
            if not sparse:
                for n, d in PAIR.iter_unpack(self.rows[offset+TIME.size:offset+self.stride]):
                    require(n < d, 'invalid dense phase')

    @staticmethod
    def _hold(column, index, initial):
        # Find the first change after this key directly in the packed column.
        lo, hi = 0, len(column)//CHANGE.size
        while lo < hi:
            mid = (lo+hi)//2
            if CHANGE.unpack_from(column, mid*CHANGE.size)[0] <= index:
                lo = mid+1
            else:
                hi = mid
        return CHANGE.unpack_from(column, (lo-1)*CHANGE.size)[1:] if lo else initial

    def sample(self, base, delta):
        return min(2**64-1, base + delta*self.rate//1000000)

    def mark(self, us):
        require(uint(us, 64), 'invalid time')
        prefix = b'TM01' + TIME.pack(us) + self.digest
        return prefix + CRC.pack(zlib.crc32(prefix))

    def restore(self, mark):
        require(len(mark) == 48, 'invalid position length')
        us = TIME.unpack_from(mark, 4)[0]
        require(mark == self.mark(us), 'invalid or mismatched position')
        return us

    def record(self, us):
        require(uint(us, 64), 'invalid time')
        index = bisect_right(self.times, us)-1
        if self.template is not None:
            q = self.template
            holds = dict(q.holds)
            if index and self.columns is not None:
                holds = {name: self._hold(column, index, initial)
                         for (name, initial), column in zip(q.holds, self.columns)}
            elif index:
                pos = (index-1)*self.stride + TIME.size
                pairs = PAIR.iter_unpack(self.rows[pos:index*self.stride])
                holds = dict(zip(holds, pairs))
            return self.edition.save(self.sample(q.sample, us), crop=q.crop, size=q.size, holds=holds)
        start, base, q = self.keys[index]
        return self.edition.save(self.sample(base, us-start), crop=q.crop,
                                 size=q.size, holds=dict(q.holds))


def gallery_mark(data, name, painting):
    require(156 <= len(data) <= 18444 and data[:4] == b'TG01', 'invalid gallery')
    count, = LENGTH.unpack_from(data, 4)
    require(len(data) == 12+144*count and zlib.crc32(data[:-4]) == CRC.unpack(data[-4:])[0],
            'invalid gallery length or checksum')
    previous, selected = b'', None
    for raw, digest, mark in Struct('<64s32s48s').iter_unpack(data[8:-4]):
        key = raw.rstrip(b'\0')
        require(key > previous and re.fullmatch(rb'[A-Za-z0-9._-]{1,64}', key), 'invalid member key')
        require(mark[:4] == b'TM01' and zlib.crc32(mark[:44]) == CRC.unpack(mark[44:])[0],
                'invalid member position')
        previous = key
        if key.decode('ascii') == name:
            require(sha256(painting).digest() == digest, 'painting changed')
            selected = mark
    require(selected is not None, 'missing member')
    return selected


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('painting')
    parser.add_argument('take')
    parser.add_argument('us', type=int, nargs='?')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--resume')
    group.add_argument('--gallery', nargs=2, metavar=('FILE', 'KEY'))
    parser.add_argument('--mark', action='store_true')
    args = parser.parse_args()
    with open(args.painting, 'rb') as f:
        painting = f.read(request.WIRE+1)
        scene = request.decode(painting)
    with open(args.take, 'rb') as f:
        take = Take(scene, f.read(LIMIT+1))
    if args.gallery is not None:
        if args.us is not None or args.mark:
            parser.error('gallery requires a file and member key')
        with open(args.gallery[0], 'rb') as f:
            args.us = take.restore(gallery_mark(f.read(18445), args.gallery[1], painting))
    if args.resume is not None:
        if args.us is not None or args.mark:
            parser.error('resume requires only a position file')
        with open(args.resume, 'rb') as f:
            args.us = take.restore(f.read(49))
    if args.us is None:
        parser.error('supply microseconds or --resume')
    if args.mark:
        sys.stdout.buffer.write(take.mark(args.us))
        sys.exit(0)
    record = take.record(args.us)
    rgba, events = scene.evaluate(record)
    sys.stdout.buffer.write(rgba)
    for name in events:
        print(name, file=sys.stderr)
