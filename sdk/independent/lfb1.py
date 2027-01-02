"""Independent LFB1 reader and direct evaluator. See ../media/LFB1.md."""

import argparse
import gzip
import re
import struct
import sys
import zlib
from dataclasses import dataclass
from typing import NamedTuple

LIMIT = 33_554_432
PITCH = 1720
EDGE, CELLS = 1 << 20, (1 << 32) - 1
FIXED = 64
PAIR = struct.Struct("<II")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def uint(value, bits):
    return type(value) is int and 0 <= value < 1 << bits


def opaque(ink):
    return uint(ink, 32) and ink >> 24 == 255


class Event(NamedTuple):
    clock: int
    a: int
    b: int
    c: int
    e: int
    name: str

    def active(self, phases):
        n, d = phases[self.clock]
        after = n * self.b >= d * self.a
        before = n * self.e < d * self.c
        if self.a * self.e < self.c * self.b:
            return after and before
        return after or before


class Layer(NamedTuple):
    ink: int
    clock: int
    offsets: tuple

    def runs(self, data, phases):
        slot = 0
        if self.clock != FIXED:
            n, d = phases[self.clock]
            slot = n * (len(self.offsets) - 1) // d
        start, end = self.offsets[slot:slot + 2]
        return PAIR.iter_unpack(data[start * 4:end * 4])


@dataclass(frozen=True)
class Program:
    width: int
    height: int
    rate: int
    background: int
    clocks: tuple
    events: tuple
    layers: tuple
    _data: memoryview
    # LFB2 addresses spans on the canvas's own width.
    pitch: int = PITCH
    large: bool = False

    def resolve(self, sample=0, *, phases=None):
        require(uint(sample, 64), "expected unsigned 64-bit sample")
        if phases is None:
            return tuple((((sample % d) * s + o) % d, d) for d, s, o in self.clocks)
        pairs = tuple(tuple(pair) for pair in phases)
        require(len(pairs) == len(self.clocks), "wrong phase count")
        for n, d in pairs:
            require(uint(n, 32) and uint(d, 32) and n < d, "invalid phase")
        return pairs

    def mask(self, sample=0, *, phases=None):
        pairs = self.resolve(sample, phases=phases)
        return sum(1 << i for i, event in enumerate(self.events) if event.active(pairs))

    def events_at(self, sample=0, *, phases=None):
        mask = self.mask(sample, phases=phases)
        return tuple(event.name for i, event in enumerate(self.events) if mask & (1 << i))

    def stack(self, x, y, sample=0, *, phases=None):
        require(uint(x, 32) and uint(y, 32) and x < self.width and y < self.height,
                "cell outside frame")
        pairs = self.resolve(sample, phases=phases)
        cell = y * self.pitch + x
        return sum(1 << i for i, layer in enumerate(self.layers)
                   if any(a <= cell < b for a, b in layer.runs(self._data, pairs)))

    def draw(self, sample=0, *, phases=None, crop=None, size=None, palette=None, hidden=()):
        pairs = self.resolve(sample, phases=phases)
        x, y, w, h = (0, 0, self.width, self.height) if crop is None else crop
        require(all(uint(v, 32) for v in (x, y, w, h)) and w and h
                and x + w <= self.width and y + h <= self.height, "invalid crop")
        cols, rows = (w, h) if size is None else size
        require(uint(cols, 32) and uint(rows, 32) and 1 <= cols <= max(3440, self.width)
                and 1 <= rows <= max(1440, self.height), "invalid output dimensions")
        if palette is None:
            palette = (self.background, *(layer.ink for layer in self.layers))
        require(len(palette) == len(self.layers) + 1 and all(map(opaque, palette)),
                "expected one opaque ink for background and each layer")
        inks = [struct.pack("<I", ink) for ink in palette]
        out = bytearray(inks[0] * (cols * rows))
        hidden = frozenset(hidden)
        require(all(uint(i, 32) and i < len(self.clocks) for i in hidden), "invalid hidden clock")
        # Invert the pixel-centre rule: the first output cell whose centre lies
        # at or past a source edge. Only the view is ever allocated.
        def first(edge, extent, count):
            return min(count, max(0, (2 * count * edge - extent + 2 * extent - 1) // (2 * extent)))
        for layer, ink in zip(self.layers, inks[1:]):
            if layer.clock in hidden:
                continue
            for a, b in layer.runs(self._data, pairs):
                row, col = divmod(a, self.pitch)
                if not y <= row < y + h:
                    continue
                top, bottom = first(row - y, h, rows), first(row - y + 1, h, rows)
                if top == bottom:
                    continue
                left = first(max(0, col - x), w, cols)
                right = first(min(w, max(0, col - x + b - a)), w, cols)
                if left < right:
                    for j in range(top, bottom):
                        out[4 * (j * cols + left):4 * (j * cols + right)] = ink * (right - left)
        return bytes(out)


def _expand_pose(source, dest, first, end, width, height, pitch, shifts):
    """Expand one right-aligned LFD1 or LFD2 record from immutable input."""
    pos = first
    while pos < end and source[pos] == 0:
        pos += 1

    def positive():
        nonlocal pos
        value = 0
        for shift in shifts:
            require(pos < end, "truncated LFD1 integer")
            byte = source[pos]
            pos += 1
            value |= (byte & 127) << shift
            if byte < 128:
                require(byte != 0 and value <= CELLS, "zero or nonminimal LFD1 integer")
                return value
        raise ValueError("oversized LFD1 integer")

    previous = 0
    for offset in range(first, end, 8):
        start = previous + positive() - 1
        length = positive()
        row, x = divmod(start, width)
        require(row < height and x + length <= width, "invalid LFD1 span")
        a = row * pitch + x
        PAIR.pack_into(dest, offset, a, a + length)
        previous = start + length
    require(pos == end, "trailing LFD1 data")


def decode(raw):
    """Validate all records, retaining the immutable bytes for lazy span reads."""
    require(isinstance(raw, bytes) and 32 <= len(raw) <= LIMIT and len(raw) % 4 == 0,
            "invalid LFB1 byte length")
    data = memoryview(raw)
    words = len(raw) // 4
    cursor = 0

    def take(count):
        nonlocal cursor
        require(cursor + count <= words, f"truncated record at word {cursor}")
        result = struct.unpack_from(f"<{count}I", data, 4 * cursor)
        cursor += count
        return result

    magic, width, height, rate, nc, nl, ne, bg = take(8)
    require(magic in (0x3142464C, 0x3144464C, 0x3242464C, 0x3244464C), "invalid layered magic")
    expanded = bytearray(raw) if magic in (0x3144464C, 0x3244464C) else None
    if expanded is not None:
        expanded[:4] = b"LFB1" if magic == 0x3144464C else b"LFB2"
        data = memoryview(expanded)
    large = magic in (0x3242464C, 0x3244464C)
    pitch = width if large else PITCH
    require(1 <= width <= (EDGE if large else PITCH) and 1 <= height <= (EDGE if large else 720)
            and width * height <= CELLS and 1 <= rate <= 1000,
            "invalid dimensions or rate")
    require(nc <= 64 and 1 <= nl <= 64 and ne <= 64, "invalid record counts")
    require(opaque(bg), "invalid background ink")

    clocks = tuple(take(3) for _ in range(nc))
    for d, step, offset in clocks:
        require(step < d and offset < d, "invalid clock")

    events = []
    names = set()
    for i in range(ne):
        clock, a, b, c, e, length, *codes = take(54)
        require(clock < nc and a < b and c < e and a * e != c * b,
                f"invalid event {i} interval")
        require(1 <= length <= 48 and max(codes[:length]) < 128, f"invalid event {i} name")
        name = bytes(codes[:length]).decode("ascii")
        require(re.fullmatch("[a-z][a-z0-9-]*", name) and name not in names,
                f"invalid or duplicate event {i} name")
        names.add(name)
        events.append(Event(clock, a, b, c, e, name))

    layers = []
    cells = 0
    for i in range(nl):
        ink, clock, poses = take(3)
        require(opaque(ink) and 1 <= poses <= 4096
                and (clock < nc or (clock == FIXED and poses == 1)), f"invalid layer {i}")
        offsets = take(poses + 1)
        require(offsets[0] == cursor, f"invalid start of layer {i}")
        for end in offsets[1:]:
            require(cursor <= end <= words and (end - cursor) % 2 == 0,
                    f"invalid pose offset in layer {i}")
            if expanded is not None:
                _expand_pose(raw, expanded, 4 * cursor, 4 * end, width, height,
                             pitch, range(0, 35 if large else 21, 7))
            previous = 0
            for a, b in PAIR.iter_unpack(data[4 * cursor:4 * end]):
                row = a // pitch
                require(previous <= a < b and row < height and b <= row * pitch + width,
                        f"invalid span in layer {i}")
                previous = b
                cells += b - a
                require(large or cells <= 64_000_000, "span budget exceeded")
            cursor = end
        layers.append(Layer(ink, clock, offsets))
    require(cursor == words, "trailing words")
    if expanded is not None:
        data = memoryview(bytes(expanded))
    return Program(width, height, rate, bg, clocks, tuple(events), tuple(layers), data, pitch, large)


def load(path):
    """Read bare LFB1, LFB2, LFD1, LFD2 or gzip by signature, bounding the decoded length."""
    with open(path, "rb") as stream:
        if stream.peek(2)[:2] == b"\x1f\x8b":
            with gzip.GzipFile(fileobj=stream) as member:
                return decode(member.read(LIMIT + 1))
        return decode(stream.read(LIMIT + 1))


def main():
    parser = argparse.ArgumentParser(description="Write packed RGBA8 or active event names")
    parser.add_argument("file")
    timing = parser.add_mutually_exclusive_group()
    timing.add_argument("--sample", type=int, default=0)
    timing.add_argument("--phases", nargs="*", metavar="N/D")
    parser.add_argument("--crop", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
    parser.add_argument("--size", type=int, nargs=2, metavar=("A", "B"))
    parser.add_argument("--events", action="store_true")
    args = parser.parse_args()
    try:
        program = load(args.file)
        phases = None
        if args.phases is not None:
            phases = [tuple(map(int, p.split("/"))) for p in args.phases]
        if args.events:
            for name in program.events_at(args.sample, phases=phases):
                print(name)
        else:
            sys.stdout.buffer.write(program.draw(args.sample, phases=phases,
                                                 crop=args.crop, size=args.size))
    except (ValueError, OSError, EOFError, zlib.error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
