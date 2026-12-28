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


def changed(pos, *values):
    return VALID[:pos] + words(*values) + VALID[pos + len(values) * 4:]


def cases():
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
    yield "empty span", VALID + shift + words(0,0,0,0)
    yield "absent trajectory", VALID + shift + words(0,0,1,1)
    yield "too many trajectories", VALID + words(0x5446494c,4097,0)
    yield "trailing words", VALID + words(0)
    yield "unaligned pack", VALID + b'X'
    yield "over capacity", VALID + bytes(33554436 - len(VALID))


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

        reject("missing file")
        compressed = gzip.compress(VALID, compresslevel=1)
        path.write_bytes(compressed)
        got = run("valid control", 0, "--dump", "demo", "0")
        if got != words(0) + BASE[4:-4] + words(0xFF123456):
            raise AssertionError("incorrect palette wrap or clipped sprite")
        run("invalid scene", 2, "--dump", "lost", "0")
        run("missing id", 2, "--dump")
        for tick in ["-1", "384", "bogus", "18446744073709551616"]:
            run("invalid tick " + tick, 2, "--dump", "demo", tick)
        for limit in ["0", "1000001", "bogus"]:
            run("invalid limit " + limit, 2, "--frames", limit)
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
