"""Deterministic LFC1 files and their answers. See CONTRACT.md."""
import gzip
import hashlib
import json
import struct
import sys
from pathlib import Path

import lfc1

HERE = Path(__file__).resolve().parent
# crowd: more inks than LFB allows and a background that ends inside a word.
# strip: wider than the LFB1 plate. speck: the smallest canvas.
SIZES = {"crowd": (97, 61), "strip": (1801, 23), "speck": (1, 1)}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def ground(w, h):
    """A gradient with texture, so every filter branch and byte value occurs."""
    out = bytearray()
    for y in range(h):
        for x in range(w):
            out += bytes(((x * 5 + y * 3) & 255, (x * x + 7 * y) & 255, (x ^ y * 11) & 255))
    return bytes(out)


def box(w, h, x, y, cols, rows):
    return [(j * w + max(0, x), j * w + min(w, x + cols)) for j in range(max(0, y), min(h, y + rows))
            if max(0, x) < min(w, x + cols)]


def painting(name):
    w, h = SIZES[name]
    clocks = [(48, 1, 0), (35, 34, 9), (4294967295, 4294967291, 17)]
    layers = [(0xFF204060, None, [box(w, h, 0, h // 2, w, 2)])]
    if name == "crowd":
        for i in range(99):
            x, y = i * 37 % w, i * 23 % h
            # Poses go out and back, so most shapes are used twice. Some are empty.
            path = [0, 1, 2, 3, 2, 1, 0, None][:3 + i % 6]
            layers.append((0xFF000000 | i * 0x25D3F1 & 0xFFFFFF, i % 3, [
                [] if k is None else box(w, h, x + k * (i % 5 - 2), y + k, 5 + i % 7, 4) for k in path]))
    elif name == "strip":
        for i in range(5):
            layers.append((0xFF10F020 + i * 0x150000, i % 3, [box(w, h, k * 36 + i * 9, i * 4, 30, 6) for k in range(48)]))
    else:
        layers.append((0xFFFFFFFF, 0, [[], [(0, 1)]]))
    return lfc1.encode(w, h, 24, clocks, layers, ground(w, h))


def views(w, h):
    for sample in (0, 1, 23, 47, 1000003):
        yield dict(sample=sample, crop=[0, 0, w, h], size=[w, h])
    yield dict(sample=5, crop=[w // 3, h // 3, w - w // 3, h - h // 3], size=[max(1, w // 4), max(1, h // 4)])
    yield dict(sample=7, crop=[w // 2, h // 2, max(1, w // 5), max(1, h // 5)], size=[max(1, w // 5), max(1, h // 5)])
    yield dict(phases=[[1, 2], [2, 7], [0, 1]], crop=[0, 0, w, h], size=[w, h])
    yield dict(phases=[[1, 2], [2, 7], [0, 1]], hidden=[0, 2], crop=[0, 0, w, h], size=[w, h])


def refusals(raw):
    w = struct.unpack(f"<{len(raw) // 4}I", raw)
    first = 8 + 3 * w[4]
    second = first + 4 + 1 + 2 + (w[first + 6] - w[first + 5])
    directory = second + 4 + w[second + 2]
    return [("width zero", 1, 0), ("another width", 1, w[1] - 1), ("height past the limit", 2, 1 << 21),
            ("no rate", 3, 0), ("65 clocks", 4, 65), ("no layers", 5, 0), ("257 layers", 5, 257),
            ("one layer fewer", 5, w[5] - 1), ("events", 6, 1), ("background too early", 7, w[7] - 1),
            ("background past the file", 7, 0xFFFFFFFF), ("step not below its denominator", 9, 48),
            ("transparent ink", first, 0x7F204060), ("still layer with two poses", first + 2, 2),
            ("unknown clock", second + 1, 3), ("no poses", second + 2, 0), ("4,097 poses", second + 2, 4097),
            ("more shapes than poses", second + 3, w[second + 2] + 1), ("no shapes", second + 3, 0),
            ("unknown shape", second + 4, w[second + 3]), ("directory gap", directory, w[directory] + 2),
            ("odd shape length", directory + 1, w[directory + 1] + 1),
            ("empty span", w[directory] + 1, 0), ("span past its row", w[directory] + 1, w[1] + 1),
            ("span past the canvas", w[directory], 0xFFFFFFF0), ("LFB2 magic", 0, 0x3242464C),
            ("padding not zero", len(w) - 1, w[-1] | 0xFF000000)]


def build():
    files, raws = {}, {}
    for name, (w, h) in SIZES.items():
        raw = raws[name] = painting(name)
        p = lfc1.Painting(raw)
        rows = [{**v, "rgba": sha(p.draw(v.get("sample", 0), v.get("phases"), v["crop"], v["size"], v.get("hidden", ())))}
                for v in views(w, h)]
        files[name] = {"width": w, "height": h, "layers": len(p.layers), "bytes": len(raw), "sha256": sha(raw), "views": rows}
    bad = []
    for label, word, value in refusals(raws["crowd"]):
        edited = bytearray(raws["crowd"])
        assert struct.unpack_from("<I", edited, 4 * word)[0] != value, label
        struct.pack_into("<I", edited, 4 * word, value)
        try:
            lfc1.Painting(bytes(edited))
        except ValueError:
            bad.append({"why": label, "file": "crowd", "word": word, "value": value})
        else:
            raise AssertionError("accepted: " + label)
    return {"files": files, "refuse": bad}, raws


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    answers, raws = build()
    text = json.dumps(answers, indent=1) + "\n"
    path = HERE / "vectors.json"
    if mode == "pin":
        path.write_text(text)
    elif mode == "check":
        if path.read_text() != text:
            raise SystemExit("vectors.json no longer matches the reference")
        print(len(raws), "paintings and", len(answers["refuse"]), "refusals match")
    elif mode == "write" and len(sys.argv) == 3:
        out = Path(sys.argv[2])
        out.mkdir(parents=True, exist_ok=True)
        for name, raw in raws.items():
            (out / (name + ".lfc")).write_bytes(raw)
            (out / (name + ".phasepaint")).write_bytes(gzip.compress(raw, 6, mtime=0))
    else:
        raise SystemExit("vectors.py check | write FOLDER | pin")


if __name__ == "__main__":
    main()
