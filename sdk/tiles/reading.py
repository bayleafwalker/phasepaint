"""Compile a smaller PT01 reading edition. Preserve all temporal and event data."""
from array import array
from pathlib import Path
import gzip
import sys
import zlib
import struct
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "blood-native/transport"))
from lfd import transform, require


def reduce_plate(raw, scale=4):
    words = memoryview(raw).cast("I")
    require(raw[:4] == b"LFB1" and tuple(words[1:4]) == (1280, 720, 60), "Expected UHD tile")
    require(scale in (2, 4, 8, 16), "Unsupported scale")
    start = 8 + 3 * words[4] + 54 * words[6]
    out = array("I", words[:start])
    out[1] //= scale
    out[2] //= scale
    # Invert the SDK's pixel-centre rule. Relative endpoints use ceil division.
    half = scale // 2
    for _ in range(words[5]):
        n = words[start+2]
        out.extend(words[start:start+3])
        table = len(out)
        out.extend([0] * (n + 1))
        for j in range(n):
            out[table+j] = len(out)
            a, b = words[start+3+j:start+5+j]
            for at in range(a, b, 2):
                left = words[at]
                y, x = divmod(left, 1720)
                if y % scale != half:
                    continue
                row = (y // scale) * 1720
                lo = (x + scale - 1 - half) // scale
                hi = (words[at+1] - y*1720 + scale - 1 - half) // scale
                if lo < hi:
                    if len(out) > out[table+j] and out[-1] == row + lo:
                        out[-1] = row + hi
                    else:
                        out.append(row + lo)
                        out.append(row + hi)
        out[table+n] = len(out)
        start = words[start+3+n]
    require(start == len(words), "Trailing data")
    return out.tobytes()


def compile_print(src, dest):
    wire = (src / "edition.pt").read_bytes()
    d = struct.unpack("<32I", wire)
    require(wire[:4] == b"PT01" and zlib.crc32(wire[:-4]) == d[31], "Bad edition")
    dest.mkdir(parents=True, exist_ok=True)
    if d[1]:
        raw = (src / "ground.rgba").read_bytes()
        require(zlib.crc32(raw) == d[2], "Mixed ground")
        # Select the identical source sample as the overlay at each coordinate.
        import numpy as np
        rgba = np.frombuffer(raw, np.uint8).reshape(2160, 3840, 4)
        Image.fromarray(rgba[2::4, 2::4]).convert("RGB").save(dest / "ground.png")
    for i in range(9):
        raw = (src / f"{i}.lfb").read_bytes()
        require(len(raw) == d[4+3*i] and zlib.crc32(raw) == d[5+3*i], "Mixed tile")
        small = reduce_plate(raw)
        coded = transform(small)
        require(transform(coded, True) == small, "Transport mismatch")
        (dest / f"{i}.lfd").write_bytes(gzip.compress(coded, 9, mtime=0))


if __name__ == "__main__":
    compile_print(*map(Path, sys.argv[1:]))
