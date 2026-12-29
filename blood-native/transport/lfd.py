"""Lossless LFD1 span transport. Only the gzip member's body is transformed."""
import argparse
import gzip
from pathlib import Path
import re
import sys
import zlib

LIMIT = 32 * 1024**2
WIRE = LIMIT + 65536
PITCH = 1720


def require(ok, message):
    if not ok:
        raise ValueError(message)


def inflate(blob):
    require(len(blob) <= WIRE, 'Oversized gzip')
    reader = zlib.decompressobj(31)
    raw = reader.decompress(blob, LIMIT+1)
    require(len(raw) <= LIMIT and reader.eof and not reader.unused_data,
            'Expected one complete gzip member up to 32 MiB decoded')
    return raw


def put(buf, n):
    while n >= 128:
        buf.append((n & 127) | 128)
        n >>= 7
    buf.append(n)


def get(data, pos, end):
    number = 0
    for shift in (0, 7, 14):
        require(pos < end, 'Truncated span')
        byte = data[pos]
        pos += 1
        number |= (byte & 127) << shift
        if byte < 128:
            require(byte, 'Zero or noncanonical span')
            return number, pos
    raise ValueError('Span exceeds 21 bits')


def transform(raw, decode=False):
    require(sys.byteorder == 'little', 'Little-endian host required')
    require(32 <= len(raw) <= LIMIT and len(raw) % 4 == 0, 'Invalid word length')
    require(raw[:4] == (b'LFD1' if decode else b'LFB1'), 'Unexpected transport')
    data = bytearray(raw)
    words = memoryview(data).cast('I')
    _, w, h, hz, clocks, layers, events, fill = words[:8]
    require(1 <= w <= PITCH and 1 <= h <= 720 and 1 <= hz <= 1000 and
            clocks <= 64 and 1 <= layers <= 64 and events <= 64 and fill >> 24 == 255,
            'Invalid header')
    require(8 + 3*clocks + 54*events <= len(words), 'Short header')
    i = 8
    for _ in range(clocks):
        modulus, step, offset = words[i:i+3]
        require(max(step, offset) < modulus, 'Invalid driver')
        i += 3
    ids = set()
    for _ in range(events):
        clock, a, b, c, d, length = words[i:i+6]
        require(clock < clocks and a < b and c < d and a*d != b*c and 1 <= length <= 48,
                'Invalid event')
        name = bytes(list(words[i+6:i+6+length]))
        require(re.fullmatch(rb'[a-z][a-z0-9-]*', name) and name not in ids, 'Invalid event id')
        ids.add(name)
        i += 54
    work = 0
    for _ in range(layers):
        require(i+5 <= len(words), 'Missing layer')
        ink, clock, poses = words[i:i+3]
        require(ink >> 24 == 255 and 1 <= poses <= 4096 and
                (clock < clocks or (clock == 64 and poses == 1)), 'Invalid layer')
        base = i+3
        i = base+poses+1
        require(i <= len(words) and words[base] == i, 'Invalid pose index')
        for pose in range(poses):
            end = words[base+1+pose]
            require(i <= end <= len(words) and (end-i) % 2 == 0, 'Invalid pose range')
            previous = 0
            pos = i*4
            if decode:
                while pos < end*4 and not data[pos]:
                    pos += 1
            else:
                coded = bytearray()
            for at in range(i, end, 2):
                if decode:
                    delta, pos = get(data, pos, 4*end)
                    length, pos = get(data, pos, 4*end)
                    require(pos >= (at+2)*4, 'Overlapping expansion')
                    left = previous+delta-1
                    y, x = divmod(left, w)
                    require(y < h and x+length <= w, 'Span outside painting')
                    words[at] = y*PITCH+x
                    words[at+1] = words[at]+length
                else:
                    y, x = divmod(words[at], PITCH)
                    length = words[at+1]-words[at]
                    left = y*w+x
                    require(y < h and left >= previous and 0 < length <= w-x, 'Invalid span')
                    put(coded, left-previous+1)
                    put(coded, length)
                previous = left+length
                work += length
                require(work <= 64_000_000, 'Excessive span work')
            if decode:
                require(pos == end*4, 'Trailing pose data')
            else:
                data[pos:end*4] = bytes(end*4-pos-len(coded)) + coded
            i = end
    require(i == len(words), 'Unexpected trailing words')
    data[:4] = b'LFB1' if decode else b'LFD1'
    return bytes(data)


def smallest(blob, raw, packed):
    # Compare complete gzip members. Filtered matching suits larger delta
    # streams, while tiny paintings may do better with ordinary matching.
    best = blob
    for level, strategy in [(6, zlib.Z_DEFAULT_STRATEGY),
                            (9, zlib.Z_DEFAULT_STRATEGY), (9, zlib.Z_FILTERED)]:
        encoder = zlib.compressobj(level, zlib.DEFLATED, 31, 8, strategy)
        candidate = encoder.compress(packed) + encoder.flush()
        if len(candidate) < len(best):
            best = candidate
    if best is not blob:
        require(transform(inflate(best), decode=True) == raw, 'Packed data differs from input')
    return best


def convert(blob, mode):
    raw = inflate(blob)
    result = transform(raw, decode=mode == 'unpack')
    if mode == 'small':
        return smallest(blob, raw, result)
    if mode != 'unpack':
        require(transform(result, decode=True) == raw, 'Round-trip mismatch')
    encoded = gzip.compress(result, compresslevel=6, mtime=0)
    return blob if mode == 'best' and len(blob) <= len(encoded) else encoded


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['pack', 'best', 'small', 'unpack'])
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    try:
        with args.input.open('rb') as src:
            blob = src.read(WIRE+1)
        result = convert(blob, args.mode)
        with args.output.open('xb') as out:
            out.write(result)
        print(f'{len(blob)} -> {len(result)} bytes, {inflate(result)[:4].decode()}')
    except (ValueError, OSError, zlib.error) as error:
        parser.error(str(error))
