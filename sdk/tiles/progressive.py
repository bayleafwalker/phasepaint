"""Build a static progressive player from one locally compiled UHD print."""
from io import BytesIO
from pathlib import Path
import gzip
import shutil
import struct
import subprocess
import sys
import zlib

from PIL import Image
from reading import reduce_plate, require, transform


def bundle(src, scale):
    parent = (src / "edition.pt").read_bytes()
    d = struct.unpack("<32I", parent)
    require(parent[:4] == b"PT01" and zlib.crc32(parent[:-4]) == d[31], "Bad edition")
    require(d[1] in (0, 1) and scale in (4, 8, 16), "Bad print")
    directory = [d[0], d[1], 0, 0]
    parts = [b""]
    if d[1]:
        rgba = (src / "ground.rgba").read_bytes()
        require(len(rgba) == 3840*2160*4 and zlib.crc32(rgba) == d[2], "Mixed ground")
        import numpy as np
        sampled = np.frombuffer(rgba, np.uint8).reshape(2160, 3840, 4)[scale//2::scale, scale//2::scale]
        require(np.all(sampled[:, :, 3] == 255), "Nonopaque ground")
        buf = BytesIO()
        Image.fromarray(sampled).convert("RGB").save(buf, "PNG")
        parts[0] = buf.getvalue()
        directory[2:4] = [zlib.crc32(sampled.tobytes()), zlib.crc32(parts[0])]
    for i in range(9):
        raw = (src / f"{i}.lfb").read_bytes()
        require(len(raw) == d[4+3*i] and zlib.crc32(raw) == d[5+3*i], "Mixed plate")
        small = reduce_plate(raw, scale)
        delta = transform(small)
        require(transform(delta, True) == small, "Transport mismatch")
        packed = gzip.compress(delta, 9, mtime=0)
        directory.extend([len(small), zlib.crc32(small), zlib.crc32(packed)])
        parts.append(packed)
    table = struct.pack("<31I", *directory)
    result = (struct.pack("<4s11I", b"PB01", scale, *map(len, parts)) + parent +
              table + struct.pack("<I", zlib.crc32(table)) + b"".join(parts))
    require(len(result) <= 8*1024*1024, "Base exceeds transfer budget")
    return result + struct.pack("<I", zlib.crc32(result))


def build(src, dest, scale=8):
    site = src / "site"
    require(not dest.resolve().is_relative_to(src.resolve()) and
            not src.resolve().is_relative_to(dest.resolve()), "Use a separate output directory")
    data = bundle(src, scale)
    parent = (site / "edition.pt").read_bytes()
    require(data[48:176] == parent, "Different website edition")
    d = struct.unpack("<32I", parent)
    html = (site / "index.html").read_text()
    require(html.count("<canvas ") == 1 and "data-progressive" not in html, "Expected a direct print")
    require(bool(d[1]) == ("data-ground" in html), "Ground declaration mismatch")
    files = ["edition.pt", "poster.webp", "CREDIT.txt"]
    for i in range(9):
        name = f"{i}.pp"
        require(zlib.crc32((site / name).read_bytes()) == d[6+3*i], "Mixed packed plate")
        files.append(name)
    if d[1]:
        require(zlib.crc32((site / "ground.png").read_bytes()) == d[3], "Mixed website ground")
        files.append("ground.png")
    require(d[1] or not (dest / "ground.png").exists(), "Use a clean output for a different painting")
    subprocess.run(["node", str(Path(__file__).with_name("build.mjs")), str(dest)], check=True)
    for name in files:
        shutil.copyfile(site / name, dest / name)
    (dest / "base.pb").write_bytes(data)
    (dest / "index.html").write_text(html.replace("<canvas ", "<canvas data-progressive "))
    print(dest, len(data), "base bytes", 3840//scale, 2160//scale)


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv)>3 else 8)
