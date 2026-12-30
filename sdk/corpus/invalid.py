"""One fault per edition, with valid outer checksums unless under test."""
import gzip
import json
import struct
import zlib


def word(raw, offset, value):
    out = bytearray(raw)
    struct.pack_into('<I', out, offset, value)
    return bytes(out)


def damaged(raw):
    return raw[:-1]+bytes([raw[-1]^1])


def envelope(meta, payload):
    def entry(tag, start, data):
        return struct.pack('<4sIII', tag, start, len(data), zlib.crc32(data))
    offset = 48+len(meta)
    return (struct.pack('<4sIII', b'PP01', offset+len(payload), 2, 0)
            + entry(b'META', 48, meta) + entry(b'DATA', offset, payload) + meta + payload)


def body_cases(fmt, raw):
    if fmt in ('LFB1', 'LFD1'):
        clocks, _, events = struct.unpack_from('<III', raw, 16)
        layer = 4*(8+3*clocks+54*events)
        yield 'clock', 'zero clock denominator', word(raw, 32, 0)
        yield 'ink', 'nonopaque layer ink', word(raw, layer, 1)
        if fmt == 'LFB1':
            yield 'span', 'span outside the painting', word(raw, len(raw)-4, 0xffffffff)
        else:
            yield 'varint', 'unterminated final span', raw[:-1]+b'\x80'
    elif fmt == 'PN01':
        for label, reason in [('path', 'unpaired coordinate'), ('paint', 'reversed gradient'),
                              ('mirror', 'unknown reflection clock')]:
            scene = json.loads(raw[4:])
            if label == 'path':
                scene[6][0][2].append(0)
            elif label == 'paint':
                scene[5][0][2:4] = [1, 0]
            else:
                scene[7][1] = len(scene[4])
            yield label, reason, b'PN01'+json.dumps(scene, separators=(',', ':')).encode()
    elif fmt == 'QFP1':
        yield 'period', 'wrong pose count', word(raw, 12, 385)
        yield 'sprites', 'too many sprites', word(raw, 20, 129)
        yield 'command', 'missing final command', word(raw, len(raw)-4, 1)
    elif fmt == 'QFP2':
        yield 'kind', 'unknown block kind', word(raw, 8, 7)
        yield 'length', 'empty transport block', word(raw, 12, 0)
        yield 'count', 'extra block after declared end', word(raw, 4, struct.unpack_from('<I', raw, 4)[0]-1)


def editions(fmt, wire):
    offset = struct.unpack_from('<I', wire, 36)[0]
    meta, payload = wire[48:offset], wire[offset:]
    if envelope(meta, payload) != wire:
        raise ValueError('unexpected PP01 template')
    yield 'directory', 'damaged DATA checksum', damaged(wire)
    yield 'metadata', 'duplicate escaped title key', envelope(b'{"ti\\u0074le":"",'+meta[1:], payload)
    yield 'gzip', 'damaged gzip CRC', envelope(meta, payload[:-8]+damaged(payload[-8:-4])+payload[-4:])
    for label, reason, bad in body_cases(fmt, gzip.decompress(payload)):
        yield label, reason, envelope(meta, gzip.compress(bad, mtime=0))
