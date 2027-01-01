"""TK01 timed camera and phase requests. Uses only the standalone reader."""
import argparse
from bisect import bisect_right
from struct import Struct
import sys
import zlib

import request
from lfb1 import Program, require, uint

HEADER = Struct('<4sII')
ROW = Struct('<QII')
CRC = Struct('<I')
LIMIT = 8 << 20


class Take:
    def __init__(self, edition, wire):
        require(isinstance(wire, bytes) and 80 <= len(wire) <= LIMIT, 'invalid take length')
        tag, count, rate = HEADER.unpack_from(wire)
        program = edition.program
        require(tag == b'TK01' and rate == (program.rate if isinstance(program, Program) else program.hz)
                and 0 < rate <= 1000000, 'wrong take or rate')
        require(0 < count <= 65536 and 16 + 64 * count <= len(wire), 'invalid key count')
        require(zlib.crc32(wire[:-4]) == CRC.unpack(wire[-4:])[0], 'damaged take')
        pos = HEADER.size + count * ROW.size
        rows = list(ROW.iter_unpack(wire[HEADER.size:pos]))
        self.times = []
        self.keys = []
        self.edition = edition
        self.rate = rate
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

    def sample(self, base, delta):
        return min(2**64-1, base + delta*self.rate//1000000)

    def record(self, us):
        require(uint(us, 64), 'invalid time')
        start, base, q = self.keys[bisect_right(self.times, us)-1]
        return self.edition.save(self.sample(base, us-start), crop=q.crop,
                                 size=q.size, holds=dict(q.holds))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('painting')
    parser.add_argument('take')
    parser.add_argument('us', type=int)
    args = parser.parse_args()
    with open(args.painting, 'rb') as f:
        scene = request.decode(f.read(request.WIRE+1))
    with open(args.take, 'rb') as f:
        record = Take(scene, f.read(LIMIT+1)).record(args.us)
    rgba, events = scene.evaluate(record)
    sys.stdout.buffer.write(rgba)
    for name in events:
        print(name, file=sys.stderr)
