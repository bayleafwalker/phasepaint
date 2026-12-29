"""LFR1 delivery patch between two validated, inflated Life programs."""
import argparse
from hashlib import sha256
import struct
from pathlib import Path
import zlib

from lfd import LIMIT, WIRE, inflate, require, transform

# Signature, expanded target bytes, operations, base/target/target-gzip
# SHA-256, gzip encoding recipe and exact ten-byte header.
HEADER = struct.Struct('<4sII32s32s32sB10s')
OP = struct.Struct('<II')
LITERAL = 0xffffffff
MAX_OPS = 100_000
MAX_BODY = HEADER.size + LIMIT + OP.size * MAX_OPS
RECIPES = [(6, 0), (9, 0), (9, zlib.Z_FILTERED)]


def digest(data):
    return sha256(data).digest()


def encode(raw, recipe, header):
    level, strategy = RECIPES[recipe]
    encoder = zlib.compressobj(level, zlib.DEFLATED, 31, 8, strategy)
    data = encoder.compress(raw) + encoder.flush()
    return header + data[10:]


def segments(raw):
    # The caller validates every pose index and span with transform first.
    words = memoryview(raw).cast('I')
    i = 8 + 3*words[4] + 54*words[6]
    yield ('header',), (0, i*4)
    for layer in range(words[5]):
        table = i+3
        count = words[i+2]
        yield (layer,), (4*i, 4*words[table])
        for pose in range(count):
            yield (layer, pose), (4*words[table+pose], 4*words[table+pose+1])
        i = words[table+count]


def operations(base, target):
    old = dict(segments(base))
    result = []

    def emit(source, length):
        if not length:
            return
        if result:
            start, size = result[-1]
            if start == source == LITERAL or start+size == source:
                result[-1] = (start, size+length)
                return
        result.append((source, length))

    for key, (a, b) in segments(target):
        x, y = old.get(key, (0, 0))
        cap = min(y-x, b-a)
        if cap and base[x:x+cap] == target[a:a+cap]:
            prefix = cap
        else:
            prefix = 0
            while prefix < cap and base[x+prefix] == target[a+prefix]:
                prefix += 1
        suffix = 0
        while suffix < cap-prefix and base[y-1-suffix] == target[b-1-suffix]:
            suffix += 1
        emit(x, prefix)
        # Small edited poses often have untouched runs between two
        # corrected edges. Match internal anchors with bounded work.
        left, right = a+prefix, b-suffix
        if (right-left >= 16 and max(y-x, b-a) <= 4096 and
                len(result) + 2*((right-left)//16) + 3*(64*385+1) < MAX_OPS):
            anchors = {base[i:i+16]: i for i in range(x, y-15)}
            at = left
            while at+16 <= right:
                match = anchors.get(target[at:at+16])
                if match is None:
                    at += 1
                    continue
                length = 16
                while at+length < right and match+length < y and base[match+length] == target[at+length]:
                    length += 1
                emit(LITERAL, at-left)
                emit(match, length)
                left = at = at+length
        emit(LITERAL, right-left)
        emit(y-suffix, suffix)
    return result


def make(old, new):
    base, target = inflate(old), inflate(new)
    for raw in (base, target):
        transform(raw, decode=raw[:4] == b'LFD1')
    require(new[:4] == b'\x1f\x8b\x08\0', 'Unsupported gzip header')
    candidates = [0, 1, 2] if new[8] != 2 else [2, 1, 0]
    recipe = next((i for i in candidates if encode(target, i, new[:10]) == new), None)
    require(recipe is not None, 'Unsupported gzip recipe, serve full pack')
    ops = operations(base, target)
    require(0 < len(ops) <= MAX_OPS, 'Too many operations')
    body = bytearray(HEADER.pack(b'LFR1', len(target), len(ops), digest(base),
                                 digest(target), digest(new), recipe, new[:10]))
    offset = 0
    for source, length in ops:
        body += OP.pack(source, length)
        if source == LITERAL:
            body += target[offset:offset+length]
        offset += length
    patch = zlib.compress(body, 9)
    require(len(patch) <= WIRE, 'Oversize patch, serve full pack')
    return patch


def restore(old, patch, expected, *, repack=True):
    require(0 < len(patch) <= WIRE and digest(patch) == expected, 'Unexpected patch')
    decoder = zlib.decompressobj()
    body = decoder.decompress(patch, MAX_BODY+1)
    require(HEADER.size <= len(body) <= MAX_BODY and decoder.eof and
            not decoder.unused_data, 'Invalid patch body')
    magic, size, count, previous, current, packed, recipe, header = HEADER.unpack_from(body)
    require(magic == b'LFR1' and 32 <= size <= LIMIT and size % 4 == 0 and
            0 < count <= MAX_OPS and recipe < len(RECIPES) and
            header[:4] == b'\x1f\x8b\x08\0', 'Invalid patch header')
    base = inflate(old)
    require(digest(base) == previous, 'Incorrect base')
    pos = HEADER.size
    target = bytearray()
    for _ in range(count):
        require(pos + OP.size <= len(body), 'Truncated operation')
        source, length = OP.unpack_from(body, pos)
        pos += OP.size
        require(0 < length <= size-len(target), 'Invalid operation length')
        if source == LITERAL:
            require(pos+length <= len(body), 'Short literal')
            target += body[pos:pos+length]
            pos += length
        else:
            require(source+length <= len(base), 'Copy outside base')
            target += base[source:source+length]
    require(pos == len(body) and len(target) == size and digest(target) == current
            and target[:4] in (b'LFB1', b'LFD1'), 'Unexpected result')
    if not repack:
        return bytes(target)
    result = encode(target, recipe, header)
    require(len(result) <= WIRE and digest(result) == packed, 'Gzip differs, use full pack')
    return result


def read(path):
    with path.open('rb') as f:
        return f.read(WIRE+1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest='mode', required=True)
    for name in ['make', 'apply']:
        tool = modes.add_parser(name)
        tool.add_argument('base', type=Path)
        tool.add_argument('input', type=Path)
        tool.add_argument('output', type=Path)
        if name == 'apply':
            tool.add_argument('sha256')
    args = parser.parse_args()
    try:
        base, data = read(args.base), read(args.input)
        if args.mode == 'make':
            output = make(base, data)
            require(len(output) < len(data), 'No byte saving, serve full pack')
        else:
            output = restore(base, data, bytes.fromhex(args.sha256))
        with args.output.open('xb') as f:
            f.write(output)
        print(digest(output).hex())
    except (ValueError, zlib.error, OSError) as exc:
        parser.error(str(exc))
