"""The desktop player against vectors.json. Usage: check-player.py PLAYER"""
import gzip
import json
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

import lfc1
import vectors


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def package(data, clocks):
    meta = json.dumps({"title": "Vector", "clocks": [f"c{i}" for i in range(clocks)]}, separators=(",", ":")).encode()
    entry = lambda tag, at, body: tag + struct.pack("<III", at, len(body), zlib.crc32(body))
    return (b"PP01" + struct.pack("<III", 48 + len(meta) + len(data), 2, 0)
            + entry(b"META", 48, meta) + entry(b"DATA", 48 + len(meta), data) + meta + data)


def main(player):
    answers, raws = vectors.build()
    require(answers == json.loads((vectors.HERE / "vectors.json").read_text()), "vectors.json is out of date")

    def run(path, *args):
        return subprocess.run([player, str(path), *map(str, args)], capture_output=True, timeout=60)

    def out(path, *args):
        done = run(path, *args)
        require(done.returncode == 0, f"{path.name} {args}: exit {done.returncode} {done.stderr.decode()}")
        return done.stdout

    with tempfile.TemporaryDirectory() as folder:
        for name, raw in raws.items():
            p, packed = lfc1.Painting(raw), gzip.compress(raw, 6, mtime=0)
            forms = {"raw": raw, "gz": packed, "pp01": package(raw, len(p.clocks)), "pp01.gz": package(packed, len(p.clocks))}
            for form, data in forms.items():
                path = Path(folder) / f"{name}.{form}.phasepaint"
                path.write_bytes(data)
                for view in answers["files"][name]["views"]:
                    shape = [*view["crop"], *view["size"], sum(1 << i for i in view.get("hidden", ()))]
                    if "phases" in view:
                        rgba = out(path, "--draw-phases", "demo", *sum(view["phases"], []), "--view", *shape)
                    else:
                        rgba = out(path, "--seek", "demo", view["sample"], *shape)
                    require(vectors.sha(rgba) == view["rgba"], f"{path.name}: wrong pixels for {view}")
            # Damage and retained drawing, over the whole canvas and a detail.
            out(path, "--check")
            out(path, "--check", "demo", 7)
            require(out(path, "--seek", "demo", 5) == p.draw(5), f"{name}: whole frame")
            require(run(path, "--trace", "demo", 0, 0, 0, 1).returncode == 2, "layer tracing must be refused")
            require(run(path, "--flow-stream", "demo", 1, 0, 0).returncode == 2, "current playback must be refused")
        for bad in answers["refuse"]:
            edited = bytearray(raws[bad["file"]])
            struct.pack_into("<I", edited, 4 * bad["word"], bad["value"])
            path = Path(folder) / "bad.phasepaint"
            path.write_bytes(edited)
            require(run(path, "--seek", "demo", 0).returncode == 1, "accepted: " + bad["why"])
        for label, data in {"cut short": raws["crowd"][:-4], "trailing word": raws["crowd"] + bytes(4)}.items():
            path.write_bytes(data)
            require(run(path, "--seek", "demo", 0).returncode == 1, "accepted: " + label)
    print("Player matches", len(raws), "paintings in 4 forms and refuses", len(answers["refuse"]) + 2, "damaged files")


if __name__ == "__main__":
    main(sys.argv[1])
