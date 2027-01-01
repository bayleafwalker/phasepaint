"""Reopen browser positions offline. Only the host chooses a native executable."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import bounds
import request
from lfb1 import require


def document(path):
    data = request.read(path, 1 << 20)
    require(len(data) <= 1 << 20, "oversized directory or positions")
    obj = json.loads(data.decode("utf8"), object_pairs_hook=request.unique_object)
    require(type(obj) is dict, "expected object")
    return obj


def digest(data):
    return hashlib.sha256(data).hexdigest()


def directory(root):
    book = document(root / "collection.json")
    rows = book.get("rows")
    require(type(rows) is list and 1 <= len(rows) <= 128, "invalid collection")
    keys = set()
    for row in rows:
        require(type(row) is list and len(row) == 3, "invalid row")
        key, src, camera = row
        require(isinstance(key, str) and 0 < len(key.encode("utf-16-le")) <= 256
                and key not in keys, "invalid key")
        keys.add(key)
        for value in [src] if camera is None else [src, camera]:
            require(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value), "invalid digest")
    wire = json.dumps(["Phasepaint collection 1", rows], ensure_ascii=False, separators=(",", ":"))
    require(book.get("id") == digest(wire.encode()), "damaged directory")
    return book


def positions(book, path):
    state = document(path)
    require(type(state.get("version")) is int and state["version"] == 1
            and state.get("id") == book["id"], "wrong collection")
    views = state.get("views")
    count = len(book["rows"])
    require(type(views) is list and 0 < len(views) <= count, "invalid positions")
    records = {}
    for pair in views:
        require(type(pair) is list and len(pair) == 2, "invalid position")
        i, encoded = pair
        require(type(i) is int and 0 <= i < count and i not in records
                and type(encoded) is str and len(encoded) <= 4844, "invalid position")
        records[i] = base64.b64decode(encoded, validate=True)
    require("current" in state and (state["current"] is None or
            (type(state["current"]) is int and state["current"] in records)), "invalid current")
    return state["current"], records


def native_call(reader, tmp, data, record, mode):
    # Use verified bytes even if a member is replaced after the digest check.
    media, camera = tmp / "member.pp", tmp / "view.pr"
    media.write_bytes(data)
    camera.write_bytes(record)
    result = subprocess.run([reader, media, *mode, camera], capture_output=True)
    require(result.returncode == 0, "native reader rejected position")
    return result.stdout, result.stderr


def route(root, book, active, healthy, records, crop, read_member):
    # The compiler emits this optional directory only for one PI01 source.
    # Treat rectangles as hints and recheck against the selected PV01 bytes.
    manifest = document(root / "regions.json")
    cuts = manifest.get("cuts")
    require(manifest.get("id") == book["id"] and type(manifest.get("version")) is int
            and manifest["version"] == 1 and type(cuts) is list and len(cuts) == len(book["rows"]),
            "wrong region directory")
    origin = request.decode(healthy[active])
    require(origin.format == "PV01", "expected a covered panorama")
    q = origin.restore(records[active])
    x, y, w, h = crop
    require(x >= 0 and y >= 0 and w > 0 and h > 0, "invalid region")
    candidates = []
    for i, cut in enumerate(cuts):
        require(type(cut) is dict and type(cut.get("coverage")) is dict
                and type(cut.get("bytes")) is int and 0 < cut["bytes"] <= request.WIRE,
                "invalid region entry")
        box = tuple(cut["coverage"].get(k) for k in ("x", "y", "width", "height"))
        require(all(type(v) is int and 0 <= v <= 4000000 for v in box), "invalid region bounds")
        a, b, cw, ch = box
        if a <= x and b <= y and x+w <= a+cw and y+h <= b+ch:
            candidates.append((i != active, cut["bytes"], i, box))
    for _, size, i, box in sorted(candidates):
        if i in records and i not in healthy:
            continue
        data = healthy.get(i) or read_member(i)
        if data is None:
            continue
        target = request.decode(data)
        require(len(data) == size and target.format == "PV01" and target.program.coverage == box
                and target.clocks == origin.clocks and target.title == origin.title
                and all(getattr(target.program, k) == getattr(origin.program, k)
                        for k in ("width", "height", "hz", "periods")), "incompatible region")
        record = target.save(q.sample, crop=crop, size=q.size, holds=dict(q.holds))
        bounds.work(target, record)
        healthy[i], records[i] = data, record
        return i
    raise ValueError("outside available offline regions")


def replay(args, tmp):
    book = directory(args.root)
    active, records = positions(book, args.positions)
    if args.member is not None:
        require(args.member in records, "member has no saved position")
        active = args.member
    if args.replace:
        require(active is not None, "select a member to replace")
        records[active] = request.read(args.replace, request.MAX_REQUEST)
    remaining = 64 << 20
    healthy = {}
    def read_member(i):
        nonlocal remaining
        path = args.root / f"{i}.pp"
        try:
            if path.is_symlink() or not path.is_file():
                return None
            data = request.read(path, min(remaining, request.WIRE))
        except OSError:
            return None
        require(len(data) <= min(remaining, request.WIRE), "collection input limit")
        remaining -= len(data)
        return data if digest(data) == book["rows"][i][1] else None

    for i, record in records.items():
        data = read_member(i)
        if data is None:
            continue
        if args.native:
            native_call(args.native, tmp, data, record, ["--inspect", "--from"])
        else:
            bounds.work(request.decode(data), record, playback=False)
        healthy[i] = data
    require(healthy, "no readable saved positions")
    if active not in healthy:
        require(args.member is None and not args.replace and not args.region, "requested member damaged")
        active = next(iter(healthy))
    if args.region:
        active = route(args.root, book, active, healthy, records, args.region, read_member)
    if args.save:
        views = [[i, base64.b64encode(records[i]).decode()] for i in healthy]
        print(json.dumps(dict(version=1, id=book["id"], current=active, views=views)))
        return
    if args.native:
        pixels, events = native_call(args.native, tmp, healthy[active], records[active], ["--request"])
        sys.stderr.buffer.write(events)
    else:
        pixels, names = request.decode(healthy[active]).evaluate(records[active])
        for name in names:
            print(name, file=sys.stderr)
    sys.stdout.buffer.write(pixels)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("positions", type=Path)
    parser.add_argument("--native", help="trusted phasepaint-render executable")
    parser.add_argument("--member", type=int, help="zero-based saved member")
    parser.add_argument("--replace", type=Path, help="PR01 for selected member")
    parser.add_argument("--region", nargs=4, type=int, metavar=("X", "Y", "WIDTH", "HEIGHT"),
                        help="move the selected view within a single-source offline collection")
    parser.add_argument("--save", action="store_true", help="emit updated positions instead of RGBA")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory() as work:
            replay(args, Path(work))
    except (ValueError, OSError, RecursionError) as exc:
        parser.error(str(exc))
