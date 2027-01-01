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
    for i, record in records.items():
        path = args.root / f"{i}.pp"
        try:
            if path.is_symlink() or not path.is_file():
                continue
            data = request.read(path, min(remaining, request.WIRE))
        except OSError:
            continue
        require(len(data) <= min(remaining, request.WIRE), "collection input limit")
        remaining -= len(data)
        if digest(data) != book["rows"][i][1]:
            continue
        if args.native:
            native_call(args.native, tmp, data, record, ["--inspect", "--from"])
        else:
            bounds.work(request.decode(data), record, playback=False)
        healthy[i] = data
    require(healthy, "no readable saved positions")
    if active not in healthy:
        require(args.member is None and not args.replace, "requested member damaged")
        active = next(iter(healthy))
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
    parser.add_argument("--save", action="store_true", help="emit updated positions instead of RGBA")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory() as work:
            replay(args, Path(work))
    except (ValueError, OSError, RecursionError) as exc:
        parser.error(str(exc))
