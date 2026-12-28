"""Exercise the installed Blood player with disposable packs and no display."""

import gzip
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile


def words(*xs):
    return struct.pack(f"<{len(xs)}I", *xs)


W, H, N = 1720, 720, 384
BASE = words(0xFF000000) * (W * H)
HEADER = words(0x31504651, W, H, N, 1, 1)
# A single patch selects the first pixel. A clipped sprite writes the last.
PATCH = words(1, 16, 1, 0, 15) + words(*range(16)) + words(1) * N
SPRITE = words(2, 1, 0xFF123456, 0xFF654321)
COMMAND = words(1, 0, W - 1, H - 1, 255)
END = words(0) * (N - 1)
VALID = HEADER + BASE + PATCH + SPRITE + COMMAND + END


def raw(data):
    return words(0, len(data)//4) + data


# Exercise every transport filter with the same visible result as VALID.
# The second command clips completely. Both LIFT spans use a zero offset.
BLOCKS = [
    raw(HEADER),
    words(1, W*H) + bytes(1020) + words(0xFF000000) + b"\xff" * (W*H),
    raw(PATCH[:12]),
    words(5, 1, 0),
    words(2, 1) + struct.pack("<H", 15),
    raw(PATCH[20:] + SPRITE + words(2)),
    words(4, 8, 0, 0, W-1, W, H-1, 0, 255, 255),
    raw(END + words(0x5446494C, 1, 2) + bytes(4*N)),
    words(3, 6, 0, W*H-1, 1, 1, 0, 0),
]
COMPACT = words(0x32504651, len(BLOCKS)) + b"".join(BLOCKS)


def changed(pos, *values):
    return VALID[:pos] + words(*values) + VALID[pos + len(values) * 4:]


def cases():
    yield "excess blocks", words(0x32504651, 2049) + b"".join(BLOCKS)
    yield "truncated column", COMPACT[:-1]
    yield "transport trailing byte", COMPACT + b"X"
    yield "transport trailing words", COMPACT + words(0)
    # A complete valid stream must not mask an invalid final block.
    prefix = words(0x32504651, len(BLOCKS)+1) + COMPACT[8:]
    for label, tail in [
        ("missing block", b""), ("empty block", words(0, 0)),
        ("unknown filter", words(6, 1, 0)),
        ("decoded capacity", words(1, 8388608)),
        ("truncated table", words(1, 1) + bytes(1023)),
        ("truncated indices", words(1, 3) + bytes(1026)),
        ("truncated keys", words(2, 1) + b"X"),
        ("short triple", words(3, 2, 0, 0)),
        ("oversized column", words(4, 8196) + bytes(4*8196)),
        ("repeated addresses", words(5, 2, 1, 0)),
        ("overflowing address", words(5, 2, 0xFFFFFFFF, 1)),
    ]:
        yield label, prefix + tail
    patch = len(HEADER) + len(BASE)
    sprite = patch + len(PATCH)
    command = sprite + len(SPRITE)
    yield "magic", changed(0, 0)
    yield "dimensions", changed(4, W + 1)
    yield "period", changed(12, 0)
    yield "patch limit", changed(16, 65)
    yield "sprite limit", changed(20, 129)
    yield "truncated base", HEADER
    yield "short patch header", VALID[:patch+8]
    yield "zero path count", changed(patch, 0)
    yield "oversized path", changed(patch, 0xFFFFFFFF)
    yield "partial palette", changed(patch+4, 17)
    yield "excess banks", changed(patch+8, 25)
    yield "offset past frame", changed(patch+12, W*H)
    yield "key past bank", changed(patch+16, 16)
    yield "repeated offsets", VALID[:patch] + words(2, 16, 1, 0, 0, 15, 15) + VALID[patch+20:]
    yield "last tick invalid", changed(sprite-4, 16)
    yield "missing sprite data", VALID[:sprite+8]
    yield "zero sprite width", changed(sprite, 0)
    yield "huge sprite height", changed(sprite+4, 0xFFFFFFFF)
    yield "oversized list", changed(command, 2049)
    yield "invalid sprite index", changed(command+4, 1)
    yield "invalid opacity", changed(command+16, 256)
    yield "truncated final list", VALID[:-4]
    shift = words(0x5446494c,1,1) + words(0)*(N-1)
    yield "late negative source", VALID + shift + words(0xffffffff,0,1,0)
    yield "late positive source", VALID + shift + words(1,W*H-1,1,0)
    yield "destination crosses row", VALID + shift + words(0,W-1,2,0)
    yield "left edge wrap", VALID + shift + words(0xffffffff,W,1,0)
    yield "right edge wrap", VALID + shift + words(1,W-1,1,0)
    yield "diagonal edge wrap", VALID + shift + words(W-1,W,1,0)
    yield "empty span", VALID + shift + words(0,0,0,0)
    yield "absent trajectory", VALID + shift + words(0,0,1,1)
    yield "too many trajectories", VALID + words(0x5446494c,4097,0)
    yield "trailing words", VALID + words(0)
    yield "unaligned pack", VALID + b'X'
    yield "over capacity", VALID + bytes(33554436 - len(VALID))


def overlap(reverse):
    # The leftmost texel clips away. The centre has two translucent layers,
    # and a transparent hole in the upper sprite exposes the lower layer.
    layers = [(0xAD1397E5, 147), (0x78F5A327, 213)]
    sprites = b"".join(words(3, 1, 0xFFFFFFFF, rgba, rgba if i == 0 else 0)
                       for i, (rgba, _) in enumerate(layers))
    order = [1, 0] if reverse else [0, 1]
    commands = b"".join(words(i, 0xFFFFFFFF, 1, layers[i][1]) for i in order)
    blob = words(0x31504651, W, H, N, 0, 2) + BASE + sprites + words(2) + commands + END
    expected = bytearray(BASE)
    for i in order:
        rgba, opacity = layers[i]
        alpha = round((rgba >> 24) * opacity / 255)
        for x in range(2 if i == 0 else 1):
            for channel in range(3):
                pos = (W+x)*4 + channel
                src = (rgba >> (8*channel)) & 255
                expected[pos] = round(expected[pos] + (src - expected[pos])*alpha/255)
    return blob, expected


def main(binary):
    exe = str(Path(binary).resolve(strict=True))
    with tempfile.TemporaryDirectory(prefix="pp-negative-") as directory:
        path = Path(directory) / "demo.qfp.gz"
        env = dict(os.environ, PP_PACK_DIR=directory)
        checks = 0

        def run(label, expected, *args, message=b""):
            nonlocal checks
            result = subprocess.run([exe, *args], input=b"", capture_output=True,
                                    timeout=10, env=env)
            if (result.returncode != expected or message not in result.stderr or
                    (expected and result.stdout)):
                raise AssertionError((label, result.returncode, result.stderr[:200],
                                      len(result.stdout)))
            checks += 1
            return result.stdout

        def reject(label):
            run(label, 1, "--dump", "demo", "0", message=b"Invalid or missing scene pack")

        # The current catalog is built from files present in PP_PACK_DIR, so
        # an empty directory has no selectable "demo" entry to load. Reject
        # at scene selection rather than expecting a missing-file load error.
        run("empty catalog", 2, "--dump", "demo", "0")
        compressed = gzip.compress(VALID, compresslevel=1)
        path.write_bytes(compressed)
        got = run("valid control", 0, "--dump", "demo", "0")
        if got != words(0) + BASE[4:-4] + words(0xFF123456):
            raise AssertionError("incorrect palette wrap or clipped sprite")
        path.write_bytes(gzip.compress(COMPACT, compresslevel=1))
        if run("QFP2 control", 0, "--dump", "demo", "0") != got:
            raise AssertionError("QFP2 changed the frame")
        # A clipped sprite disappears, a moving span returns to the
        # resting position and an unchanged later track wins an overlap.
        later = words(1,16,1,0,0) + words(0xFF334455)*16 + words(0)*N
        moving = PATCH[:-4*N] + words(1,2) + words(2)*(N-2)
        lift = words(0x5446494C,1,1) + words(W+1) + words(0)*(N-1) + words(W,1,0)
        plate = BASE[:4*(2*W+1)] + words(0xFFABCDEF) + BASE[4*(2*W+2):]
        fixture = (words(0x31504651,W,H,N,2,1) + plate + moving + later
                   + SPRITE + COMMAND + END + lift)
        path.write_bytes(gzip.compress(fixture,compresslevel=1))
        first = run("sparse cold pose",0,"--dump","demo","0")
        second = run("sparse second pose",0,"--dump","demo","1")
        if first[4*W:4*W+4] != words(0xFFABCDEF) or second != words(0xFF334455)+plate[4:]:
            raise AssertionError("incorrect sparse control")
        result = subprocess.run([exe,"--compare","demo"],input=first+second,env=env,
                                capture_output=True,timeout=10)
        if result.returncode!=1 or b"Reference mismatch at tick 2" not in result.stderr:
            raise AssertionError("sequential overlap, old sprite or resting span mismatch")
        # Hit the highest bit of the overlap mask with a held final layer.
        fillers = b"".join(words(1,16,1,x,0)+words(0xff000000)*16+words(0)*N
                           for x in range(1,63))
        top = (words(0x31504651,W,H,N,64,1) + plate + moving + fillers + later
               + SPRITE + COMMAND + END + lift)
        path.write_bytes(gzip.compress(top,compresslevel=1))
        result = subprocess.run([exe,"--compare","demo"],input=first+second,env=env,
                                capture_output=True,timeout=10)
        if result.returncode!=1 or b"Reference mismatch at tick 2" not in result.stderr:
            raise AssertionError("held track 63 lost its pixel")
        checks += 1
        for reverse in [False, True]:
            blob, expected = overlap(reverse)
            path.write_bytes(gzip.compress(blob, compresslevel=1))
            result = run("translucent overlap", 0, "--dump", "demo", "0")
            if result != expected or result == overlap(not reverse)[1]:
                raise AssertionError("incorrect alpha rounding, clipping or layer order")
        path.write_bytes(compressed)
        run("invalid scene", 2, "--dump", "lost", "0")
        run("missing id", 2, "--dump")
        for tick in ["-1", "384", "bogus", "18446744073709551616"]:
            run("invalid tick " + tick, 2, "--dump", "demo", tick)
        for limit in ["0", "1000001", "bogus"]:
            run("invalid limit " + limit, 2, "--frames", limit)
        for args in [("lost","144","2"),("demo","0","2"),("demo","1001","2"),("demo","144","1")]:
            run("invalid stress", 2, "--stress", *args)
        run("early EOF", 1, "--compare", "demo", message=b"Reference mismatch at tick 0")
        for label, blob in cases():
            path.write_bytes(gzip.compress(blob, compresslevel=1))
            reject(label)
        for label, blob in [("raw input", VALID), ("truncated gzip", compressed[:-4]),
                            ("checksum", compressed[:-8] + bytes(4) + compressed[-4:])]:
            path.write_bytes(blob)
            reject(label)
        print(f"{checks} native loader and CLI checks passed")


if __name__ == "__main__":
    main(sys.argv[1])
