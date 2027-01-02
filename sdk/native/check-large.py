"""Hold libphasepaint, and the desktop player when given, to assurance/large.

check-large.py HARNESS [--player PHASEPAINT]
"""
import argparse
import gzip
import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "assurance/large"))
import vectors  # noqa: E402  (also puts the independent reader on the path)
import lfb1  # noqa: E402

INVALID, UNSUPPORTED, LIMIT = 1, 2, 3


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def run(command, data=b"", **kwargs):
    return subprocess.run([str(x) for x in command], input=data, capture_output=True,
                          timeout=900, **kwargs)


def package(data, clocks, meta=None):
    """One PP01 envelope."""
    if meta is None:
        meta = json.dumps({"title": "Large", "clocks": clocks}, separators=(",", ":")).encode()
    head = struct.pack("<4sIII", b"PP01", 48 + len(meta) + len(data), 2, 0)
    head += struct.pack("<4sIII", b"META", 48, len(meta), zlib.crc32(meta))
    head += struct.pack("<4sIII", b"DATA", 48 + len(meta), len(data), zlib.crc32(data))
    return head + meta + data


def request(view):
    phases = view.get("phases", [])
    hidden = sum(1 << i for i in view.get("hidden", ()))
    values = [view.get("sample", 0), hidden, *view["crop"], *view["size"], len(phases)]
    for pair in phases:
        values += pair
    return " ".join(map(str, values)) + "\n"


def library_views(harness, path, views):
    done = run([harness, "views", path], "".join(map(request, views)).encode())
    require(done.returncode == 0, f"{path.name}: exit {done.returncode} {done.stderr.decode()}")
    out, at = done.stdout, 0
    for view in views:
        end = out.index(b"\n", at)
        events = out[at:end].decode().split()[1:]
        size = 4 * view["size"][0] * view["size"][1]
        rgba = out[end + 1:end + 1 + size]
        at = end + 1 + size
        require(vectors.sha(rgba) == view["rgba"], f"{path.name}: wrong pixels for {view}")
        require(events == view["events"], f"{path.name}: events {events} for {view}")
    require(at == len(out), f"{path.name}: trailing output")


def work_estimate(raw):
    """The four counts of LFB1.md, without its canvas limit."""
    p = lfb1.decode(raw)
    spans = writes = 0
    edges = 2 * len(p.events)
    wake = 0
    for layer in p.layers:
        runs, cells = [], []
        for a, b in zip(layer.offsets, layer.offsets[1:]):
            pairs = list(struct.iter_unpack("<II", raw[4 * a:4 * b]))
            runs.append(len(pairs))
            cells.append(sum(right - left for left, right in pairs))
        spans += max(runs)
        writes += max(cells)
        if len(runs) > 1:
            edges += len(runs)
            wake += 2 * sum(runs)
    return [spans, p.width * p.height + writes, edges, wake]


def library(harness, folder, answers):
    drivers = [d["id"] for d in answers["drivers"]]
    for name, entry in answers["files"].items():
        raw = (folder / f"{name}.lfb").read_bytes()
        delta = (folder / f"{name}.lfd").read_bytes()
        require(vectors.sha(raw) == entry["lfb2"] and vectors.sha(delta) == entry["lfd2"],
                f"{name}: vectors.py wrote other bytes")
        forms = {
            "lfb": raw,
            "lfd": delta,
            "phasepaint": (folder / f"{name}.phasepaint").read_bytes(),
            "lfd.gz": gzip.compress(delta, 6, mtime=0),
            "pp01": package(raw, drivers),
            "pp01.gz": package(gzip.compress(delta, 6, mtime=0), drivers),
        }
        for suffix, data in forms.items():
            path = folder / f"{name}.form.{suffix}"
            path.write_bytes(data)
            library_views(harness, path, entry["views"])
            done = run([harness, "gallery", path])
            require(done.returncode == 0, f"{path.name}: gallery open {done.returncode} {done.stderr}")
        done = run([harness, "api", folder / f"{name}.lfb"])
        require(done.returncode == 0, f"{name}: api exit {done.returncode} {done.stderr.decode()}")
        words = done.stdout.split()
        require([int(x) for x in words[1:5]] == work_estimate(raw), f"{name}: work estimate")
        done = run([harness, "api", folder / f"{name}.lfd"])
        require(done.returncode == 0, f"{name} LFD2: api exit {done.returncode} {done.stderr.decode()}")
        print("library", name, "matches", flush=True)


def damaged_packages(folder, answers):
    """PP01 envelopes and gzip members with something wrong around the program."""
    clocks = [d["id"] for d in answers["drivers"]]
    raw = (folder / "street.lfb").read_bytes()
    packed = gzip.compress(raw, 6, mtime=0)
    good = package(packed, clocks)
    meta_end = 48 + struct.unpack_from("<I", good, 24)[0]

    def flip(at):
        return good[:at] + bytes([good[at] ^ 1]) + good[at + 1:]

    def with_meta(text):
        return package(packed, clocks, text.encode())

    names = json.dumps(clocks)
    return {
        "trailing byte after a package": good + b"\0",
        "truncated package": good[:-1],
        "package with three entries": good[:8] + b"\3" + good[9:],
        "META checksum": flip(meta_end - 2),
        "DATA checksum": flip(meta_end + 12),
        "META that is not JSON": with_meta("title"),
        "META with an unknown key": with_meta('{"author":"x"}'),
        "META with a repeated key": with_meta('{"title":"a","title":"b"}'),
        "META with too few clocks": with_meta('{"clocks":[]}'),
        "META with a repeated clock": with_meta('{"clocks":' + json.dumps([clocks[0]] * len(clocks)) + '}'),
        "META with more after it": with_meta('{"clocks":' + names + '} x'),
        "nested package": package(good, clocks),
        "package around a scene": package((folder / "street.json").read_bytes(), clocks),
        "junk after gzip inside a package": package(packed + b"junk", clocks),
        "short gzip inside a package": package(packed[:-1], clocks),
        "word after a raw program in a package": package(raw + bytes(4), clocks),
        "junk after gzip": packed + b"junk",
        "zeros after gzip": packed + bytes(16),
        "second gzip member": packed + packed,
        "word after a raw program": raw + bytes(4),
        "byte after a raw program": raw + b"\0",
    }


def refused(folder, answers):
    """Every listed edit, damaged LFD2 transports and damaged framing."""
    for i, case in enumerate(answers["refuse"]):
        raw = bytearray((folder / f"{case['file']}.lfb").read_bytes())
        struct.pack_into("<I", raw, 4 * case["word"], case["value"])
        path = folder / f"refuse-{i}.lfb"
        path.write_bytes(raw)
        yield case["why"], path
        packed = folder / f"refuse-{i}.gz"
        packed.write_bytes(gzip.compress(bytes(raw), 6, mtime=0))
        yield case["why"] + ", gzip", packed
    delta = (folder / "street.lfd").read_bytes()
    p = lfb1.decode((folder / "street.lfb").read_bytes())
    first = 4 * p.layers[0].offsets[0]
    end = 4 * p.layers[0].offsets[1]
    damage = {
        "LFD2 truncated": delta[:-4],
        "LFD2 trailing word": delta + bytes(4),
        "LFD2 empty code": delta[:end - 1] + b"\0" + delta[end:],
        "LFD2 unfinished code": delta[:end - 1] + b"\x81" + delta[end:],
        "LFD2 number past 32 bits": delta[:end - 6] + b"\x01\xff\xff\xff\xff\x7f" + delta[end:],
        "LFD2 no room for the pairs": delta[:first] + b"\x01" * (end - first) + delta[end:],
        "LFD1 magic on LFD2": b"LFD1" + delta[4:],
    }
    for i, (why, data) in enumerate(damage.items()):
        path = folder / f"damage-{i}.lfd"
        path.write_bytes(data)
        yield why, path
    for i, (why, data) in enumerate(damaged_packages(folder, answers).items()):
        path = folder / f"damage-{i}.pp"
        path.write_bytes(data)
        yield why, path


def refusals(harness, folder, answers):
    count = 0
    for why, path in refused(folder, answers):
        for mode in ("open", "gallery"):
            done = run([harness, mode, path])
            require(done.returncode in (INVALID, UNSUPPORTED, LIMIT),
                    f"{mode} accepted or crashed on {why}: {done.returncode} {done.stderr.decode()}")
        count += 1
    print("library refused", count, "damaged files", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("harness")
    parser.add_argument("--player")
    args = parser.parse_args()
    answers = json.loads((ROOT / "assurance/large/vectors.json").read_text())
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        run([sys.executable, ROOT / "assurance/large/vectors.py", "write", folder], check=True)
        library(args.harness, folder, answers)
        refusals(args.harness, folder, answers)
        if args.player:
            import importlib.util
            spec = importlib.util.spec_from_file_location("player", Path(__file__).with_name("check-large-player.py"))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            module.check(args.player, folder, answers, list(refused(folder, answers)), package)


if __name__ == "__main__":
    main()
