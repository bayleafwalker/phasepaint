"""Offline PP01 and PR01 reader for layered, panoramic and indexed programs."""

import argparse
from dataclasses import dataclass
from typing import Union
import json
import re
import struct
import sys
import zlib

import indexed
import panorama
import lfb1
from lfb1 import require, uint

WIRE = 36 << 20
HEADER = struct.Struct("<4sIIQ6I")
HOLD = struct.Struct("<48sII")
CRC = struct.Struct("<I")
MAX_REQUEST = HEADER.size + 64 * HOLD.size + CRC.size


def large(program):
    return isinstance(program, lfb1.Program) and program.large


def widest(program):
    """Large canvases may be shown at their own size."""
    return max(3440, program.width) if large(program) else 3440


def tallest(program):
    return max(1440, program.height) if large(program) else 1440


def unique_object(items):
    result = dict(items)
    require(len(result) == len(items), "duplicate metadata field")
    return result


def sections(wire):
    if not wire.startswith(b"PP01"):
        return {}, wire
    require(len(wire) >= 48 and struct.unpack_from("<3I", wire, 4) == (len(wire), 2, 0),
            "invalid PP01 header")
    parts = []
    pos = 48
    for offset, tag, limit in ((16, b"META", 8192), (32, b"DATA", WIRE)):
        name, start, count, checksum = struct.unpack_from("<4sIII", wire, offset)
        require(tag == name and start == pos and 0 < count <= limit and pos + count <= len(wire),
                "invalid PP01 directory")
        part = wire[pos:pos + count]
        require(zlib.crc32(part) == checksum, "damaged PP01 section")
        parts.append(part)
        pos += count
    require(pos == len(wire), "trailing PP01 bytes")
    try:
        meta = json.loads(parts[0].decode("utf8"), object_pairs_hook=unique_object)
    except RecursionError as exc:
        raise ValueError("nested metadata") from exc
    require(isinstance(meta, dict) and meta.keys() <= {"title", "clocks"}, "unknown metadata")
    title = meta.get("title", "")
    require(isinstance(title, str) and len(title.encode("utf-16-le")) <= 512
            and not re.search(r"[\x00-\x1f\x7f]", title), "invalid title")
    return meta, parts[1]


def inflate(data):
    if not data.startswith(b"\x1f\x8b"):
        return data
    reader = zlib.decompressobj(31)
    try:
        result = reader.decompress(data, (35 << 20) + 1)
    except zlib.error as exc:
        raise ValueError("corrupt gzip member") from exc
    require(len(result) <= (35 << 20) and reader.eof and not reader.unused_data,
            "oversized, truncated or concatenated gzip member")
    return result


@dataclass(frozen=True)
class Request:
    sample: int
    crop: tuple
    size: tuple
    holds: tuple


@dataclass(frozen=True)
class Edition:
    program: Union[lfb1.Program, indexed.Indexed, panorama.Panorama]
    title: str
    clocks: tuple
    checksum: int
    length: int
    format: str

    def save(self, sample=0, *, crop=None, size=None, holds=None):
        p = self.program
        x, y, w, h = (0, 0, p.width, p.height) if crop is None else crop
        cols, rows = (w, h) if size is None else size
        require(uint(sample, 64) and all(uint(i, 32) for i in (x, y, w, h, cols, rows))
                and w and h and x + w <= p.width and y + h <= p.height
                and 1 <= cols <= widest(p) and 1 <= rows <= tallest(p), "invalid camera or sample")
        if isinstance(p, panorama.Panorama):
            p.check_coverage((x, y, w, h))
        result = bytearray(HEADER.pack(b"PR01", self.checksum, self.length, sample,
                                       x, y, w, h, cols, rows))
        holds = {} if holds is None else holds
        require(isinstance(holds, dict) and holds.keys() <= set(self.clocks), "unknown clock")
        for name in self.clocks:
            if name in holds:
                n, d = holds[name]
                require(uint(n, 32) and uint(d, 32) and n < d, "invalid hold")
                result.extend(HOLD.pack(name.encode("ascii"), n, d))
        return bytes(result) + CRC.pack(zlib.crc32(result))

    def restore(self, record):
        require(isinstance(record, bytes) and 48 <= len(record) <= MAX_REQUEST
                and (len(record) - 48) % HOLD.size == 0, "invalid PR01 length")
        require(zlib.crc32(record[:-4]) == CRC.unpack(record[-4:])[0], "damaged PR01")
        tag, crc, length, sample, x, y, w, h, cols, rows = HEADER.unpack_from(record)
        require((tag, crc, length) == (b"PR01", self.checksum, self.length), "wrong edition")
        require(w and h and x + w <= self.program.width and y + h <= self.program.height
                and 1 <= cols <= widest(self.program) and 1 <= rows <= tallest(self.program),
                "invalid camera")
        if isinstance(self.program, panorama.Panorama):
            self.program.check_coverage((x, y, w, h))
        directory = {name.encode("ascii").ljust(48, b"\0"): i for i, name in enumerate(self.clocks)}
        holds = []
        last = -1
        for slot, n, d in HOLD.iter_unpack(record[HEADER.size:-4]):
            i = directory.get(slot, -1)
            require(i > last and n < d, "invalid or unordered hold")
            holds.append((self.clocks[i], (n, d)))
            last = i
        return Request(sample, (x, y, w, h), (cols, rows), tuple(holds))

    def evaluate(self, record, *, hidden=()):
        q = self.restore(record)
        if isinstance(self.program, indexed.Indexed):
            require(not hidden, "indexed visibility unavailable")
            return self.program.draw(q.sample, crop=q.crop, size=q.size), ()
        if isinstance(self.program, panorama.Panorama):
            require(not hidden, "panoramic visibility unavailable")
            return self.program.draw(q.sample, q.crop, q.size, dict(q.holds)), ()
        fixed = dict(q.holds)
        phases = [fixed.get(k, v) for k, v in zip(self.clocks, self.program.resolve(q.sample))]
        hidden = frozenset(hidden)
        require(hidden <= set(self.clocks), "invalid hidden clock")
        indices = [i for i, name in enumerate(self.clocks) if name in hidden]
        return (self.program.draw(phases=phases, crop=q.crop, size=q.size, hidden=indices),
                self.program.events_at(phases=phases))


def decode(wire):
    require(isinstance(wire, bytes) and 4 <= len(wire) <= WIRE, "invalid wire length")
    meta, data = sections(wire)
    raw = inflate(data)
    if raw[:4] in (b"PN01", b"PV01"):
        p = panorama.Panorama(raw)
        if wire.startswith(b"PP01"):
            names = meta.get("clocks", [f"clock-{i}" for i in range(len(p.clocks))])
            require(meta.get("title", "") == p.title and names == list(p.clocks),
                    "conflicting panorama metadata")
        return Edition(p, p.title, p.clocks, zlib.crc32(wire), len(wire), raw[:4].decode("ascii"))
    p = indexed.Indexed(raw) if raw[:4] in (b"QFP1", b"QFP2") else lfb1.decode(raw)
    clocks = meta.get("clocks", [f"clock-{i}" for i in range(len(p.clocks))])
    require(isinstance(clocks, list) and len(clocks) == len(p.clocks)
            and all(isinstance(k, str) and re.fullmatch("[a-z][a-z0-9-]{0,47}", k) for k in clocks)
            and len(set(clocks)) == len(clocks), "invalid clock directory")
    return Edition(p, meta.get("title", ""), tuple(clocks), zlib.crc32(wire), len(wire), raw[:4].decode("ascii"))


def read(path, limit):
    with open(path, "rb") as f:
        return f.read(limit + 1)


def main():
    parser = argparse.ArgumentParser(description="Render a saved request offline")
    parser.add_argument("edition")
    parser.add_argument("request")
    output = parser.add_mutually_exclusive_group()
    output.add_argument("--events", action="store_true")
    output.add_argument("--with-events", action="store_true", help="RGBA on stdout, active names on stderr")
    args = parser.parse_args()
    try:
        scene = decode(read(args.edition, WIRE))
    except ValueError as exc:
        parser.exit(3, f"invalid painting: {exc}\n")
    except OSError as exc:
        parser.exit(1, f"{exc}\n")
    try:
        pixels, events = scene.evaluate(read(args.request, MAX_REQUEST))
    except OSError as exc:
        parser.exit(1, f"{exc}\n")
    except ValueError as exc:
        parser.error(str(exc))
    if args.events or args.with_events:
        for name in events:
            print(name, file=sys.stderr if args.with_events else sys.stdout)
    if not args.events:
        sys.stdout.buffer.write(pixels)


if __name__ == "__main__":
    main()
