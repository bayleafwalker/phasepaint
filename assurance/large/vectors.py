"""Deterministic large paintings, and the answers every reader must give."""
import base64
import gzip
import hashlib
import json
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "sdk/independent"))
import lfb1  # noqa: E402

HZ = 12
LAST = (1 << 64) - 1
MASK = bytes(255 if (x * x + y * 7) % 5 < 2 else 0 for y in range(9) for x in range(13))


def scene(name, w, h):
    """A plate, a walker reaching every corner, a mask and a lamp on another clock."""
    far = [[0, 0], [w - 40, 0], [w - 40, h - 30], [0, h - 30], [w // 2, h // 2], [w // 3, h - 30]]
    return {
        "version": 2, "id": name, "width": w, "height": h,
        "clocks": [{"id": "walk"}, {"id": "lamp"}],
        "events": [{"id": "lit", "clock": "lamp", "start": [1, 4], "end": [3, 4]}],
        "layers": [
            {"kind": "plate", "id": "ground", "rect": [0, 0, w, h], "color": "#123456"},
            {"kind": "plate", "id": "post", "rect": [w - 7, h // 4, 5, 200], "color": "#8899aa"},
            {"kind": "pose", "id": "walker", "clock": "walk", "rect": [0, 0, 40, 30],
             "path": far, "color": "#ffcc44"},
            {"kind": "mask", "id": "sign", "rect": [w - 60, h - 20, 13, 9],
             "coverage": base64.b64encode(MASK).decode(), "color": "#ee4466"},
            {"kind": "pose", "id": "glow", "clock": "lamp", "rect": [0, 0, 3, 2],
             "path": [[w - 3, h - 2], [w - 9, h - 5]], "color": "#55ffee"},
        ]}


DRIVERS = [{"id": "walk", "seconds": [1, 1], "offset": [0, 1]},
           {"id": "lamp", "seconds": [3, 2], "offset": [1, 4]}]
CLOCKS = [(12, 1, 0), (36, 2, 9)]
SIZES = {"edge": (1721, 720), "portrait": (1080, 1920), "street": (200000, 900),
         "tower": (900, 150000), "square": (60000, 60000), "limit": (1048576, 4095),
         "area": (65537, 65535)}


def ink(color):
    r, g, b = bytes.fromhex(color[1:])
    return r | g << 8 | b << 16 | 255 << 24


def spans(layer, pose, w):
    x, y, cols, rows = layer["rect"]
    if "path" in layer:
        x, y = layer["path"][pose]
    for j in range(rows):
        base = (y + j) * w + x
        if layer["kind"] != "mask":
            yield base, base + cols
            continue
        row = MASK[j * cols:(j + 1) * cols] + b"\0"
        start = None
        for i, v in enumerate(row):
            if v and start is None:
                start = i
            elif not v and start is not None:
                yield base + start, base + i
                start = None


def program(s):
    w, h, layers = s["width"], s["height"], s["layers"]
    words = [0x3242464C, w, h, HZ, 2, len(layers), 1, ink(layers[0]["color"])]
    for clock in CLOCKS:
        words += clock
    words += [1, 1, 4, 3, 4, 3, *b"lit", *[0] * 45]
    for layer in layers:
        poses = [[v for pair in spans(layer, p, w) for v in pair]
                 for p in range(len(layer.get("path", [0])))]
        clock = {"walk": 0, "lamp": 1}.get(layer.get("clock"), 64)
        words += [ink(layer["color"]), clock, len(poses)]
        words.append(len(words) + len(poses) + 1)
        for pose in poses:
            words.append(words[-1] + len(pose))
        for pose in poses:
            words += pose
    return struct.pack(f"<{len(words)}I", *words)


def number(n):
    out = bytearray()
    while n >= 128:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes(out) + bytes([n])


def delta(raw):
    """LFB2 to LFD2. Each pose keeps its size and is filled from the right."""
    p, out = lfb1.decode(raw), bytearray(raw)
    for layer in p.layers:
        for a, b in zip(layer.offsets, layer.offsets[1:]):
            coded, previous = b"", 0
            for left, right in struct.iter_unpack("<II", raw[4 * a:4 * b]):
                coded += number(left - previous + 1) + number(right - left)
                previous = right
            out[4 * a:4 * b] = bytes(4 * (b - a) - len(coded)) + coded
    out[:4] = b"LFD2"
    return bytes(out)


def views(w, h):
    full = [0, 0, w, h]
    corner = [w - 64, h - 36, 64, 36]
    yield dict(sample=0, crop=full, size=[320, 180])
    yield dict(sample=7, crop=full, size=[97, 211])
    yield dict(sample=1, crop=[0, 0, 64, 36], size=[64, 36])
    yield dict(sample=2, crop=[w - 64, 0, 64, 36], size=[192, 108])
    for sample in (4, 5, 11, LAST):
        yield dict(sample=sample, crop=corner, size=[64, 36])
    yield dict(sample=5, crop=[w // 2 - 31, h // 2 - 17, 101, 53], size=[50, 77])
    yield dict(phases=[[2, 6], [1, 2]], crop=corner, size=[128, 72])
    yield dict(phases=[[2, 6], [1, 2]], hidden=[0], crop=corner, size=[64, 36])


def sha(data):
    return hashlib.sha256(data).hexdigest()


def answer(p, view):
    phases = view.get("phases")
    rgba = p.draw(view.get("sample", 0), phases=phases, crop=view["crop"], size=view["size"],
                  hidden=view.get("hidden", ()))
    return {**view, "sample": str(view["sample"])} if "sample" in view else dict(view), sha(rgba), \
        list(p.events_at(view.get("sample", 0), phases=phases))


# Word, replacement. Each must be refused, as LFB2 and with nothing else wrong.
def refusals(raw):
    p = lfb1.decode(raw)
    at = p.layers[0].offsets[0]
    w = p.width
    return [("width zero", 1, 0), ("edge past the limit", 1, (1 << 20) + 1),
            ("height past the limit", 2, (1 << 20) + 1), ("a narrower canvas", 1, w - 1),
            ("span crosses a row", at + 1, w + 1), ("empty span", at + 1, 0),
            ("spans out of order", at + 2, w - 1), ("address below the canvas", at + 1, 0xffffffff),
            ("area past 32 bits", 2, (1 << 32) // w + 1), ("LFB1 magic", 0, 0x3142464C),
            ("unknown clock", 9 + 7, 0)]


def build():
    files, scenes = {}, {}
    for name, (w, h) in SIZES.items():
        s = scene(name, w, h)
        raw = program(s)
        packed = delta(raw)
        p = lfb1.decode(raw)
        assert bytes(lfb1.decode(packed)._data) == raw, name
        rows = []
        for view in views(w, h):
            q, rgba, events = answer(p, view)
            rows.append({**q, "rgba": rgba, "events": events})
        scenes[name] = (s, raw, packed)
        files[name] = {"width": w, "height": h, "bytes": len(raw), "lfb2": sha(raw),
                       "lfd2": sha(packed), "views": rows}
    bad = []
    raw = scenes["street"][1]
    for label, word, value in refusals(raw):
        edited = bytearray(raw)
        struct.pack_into("<I", edited, 4 * word, value)
        try:
            lfb1.decode(bytes(edited))
        except ValueError:
            bad.append({"why": label, "file": "street", "word": word, "value": value})
        else:
            raise AssertionError("accepted: " + label)
    return {"hz": HZ, "drivers": DRIVERS, "files": files, "refuse": bad}, scenes


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    answers, scenes = build()
    text = json.dumps(answers, indent=1) + "\n"
    path = HERE / "vectors.json"
    if mode == "pin":
        path.write_text(text)
    elif mode == "check":
        if path.read_text() != text:
            raise SystemExit("vectors.json no longer matches the reference")
        print(len(SIZES), "paintings,", sum(len(f["views"]) for f in answers["files"].values()),
              "views and", len(answers["refuse"]), "refusals match")
    elif mode == "write" and len(sys.argv) == 3:
        out = Path(sys.argv[2])
        out.mkdir(parents=True, exist_ok=True)
        for name, (s, raw, packed) in scenes.items():
            (out / (name + ".json")).write_text(json.dumps({"scene": s, "drivers": DRIVERS}))
            (out / (name + ".lfb")).write_bytes(raw)
            (out / (name + ".lfd")).write_bytes(packed)
            (out / (name + ".phasepaint")).write_bytes(gzip.compress(raw, 6, mtime=0))
    else:
        raise SystemExit("vectors.py check | write FOLDER | pin")


if __name__ == "__main__":
    main()
