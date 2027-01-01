"""Measure resident collection switches, including the complete pipe reply."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import statistics
import struct
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[2]
sources = ["experiments/longform/demo.qfp.gz", "blood-native/packs/demo.qfp.gz"]


def compact(obj):
    return json.dumps(obj, separators=(",", ":")).encode()


def setup(work, tool, w, h):
    rows, views, references = [], [], []
    for i, source in enumerate(sources):
        wire = (root / source).read_bytes()
        path = work / f"{i}.pp"
        path.write_bytes(wire)
        view = subprocess.check_output([tool, path, "--save", "--view", "0", "0", "1720", "720", str(w), str(h)])
        camera = work / f"{i}.pr"
        camera.write_bytes(view)
        rows.append([str(i), hashlib.sha256(wire).hexdigest(), hashlib.sha256(view).hexdigest()])
        views.append([i, base64.b64encode(view).decode()])
        frames = subprocess.check_output([tool, path, "--play", camera, "2", "1"])
        assert len(frames) == 8*w*h
        references.append((frames[:4*w*h], frames[4*w*h:]))
    identity = hashlib.sha256(compact(["Phasepaint collection 1", rows])).hexdigest()
    (work / "collection.json").write_bytes(compact(dict(id=identity, rows=rows)))
    (work / "start.json").write_bytes(compact(dict(version=1, id=identity, current=0, views=views)))
    return references


def trial(tool, work, w, h, references, mode, rounds):
    command = [tool, "--collection", work, work / "start.json", "--stream", str(w*h), *mode]
    timings = {"switch": [], "repeat": []}
    start = time.perf_counter_ns()
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        try:
            for k in range(rounds+1):
                for i in range(2):
                    for sample in range(2):
                        msg = struct.pack("<BQ", i, sample)
                        before = time.perf_counter_ns()
                        p.stdin.write(msg)
                        p.stdin.flush()
                        header = p.stdout.readline()
                        actual = p.stdout.read(4*w*h)
                        end = time.perf_counter_ns()
                        if header != f"{w} {h}\n".encode() or actual != references[i][sample]:
                            raise RuntimeError(f"mismatch on round {k}, member {i}, sample {sample}")
                        if k:
                            timings["repeat" if sample else "switch"].append((end-before)/1e6)
                        elif not i and not sample:
                            first = (end-start)/1e6
            peak = int(next(line for line in Path(f"/proc/{p.pid}/status").read_text().splitlines()
                            if line.startswith("VmHWM:")).split()[1])
            p.stdin.close()
            if p.wait(timeout=10):
                raise RuntimeError("reader failed")
        finally:
            if p.poll() is None:
                p.kill()
    print(w, h, mode or "default", "first ms", round(first, 2), "peak KiB", peak,
          "median ms", {k: round(statistics.median(v), 3) for k, v in timings.items()}, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", type=Path)
    parser.add_argument("--rounds", default=10, type=int)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        for width, height in [(344, 144), (1720, 720)]:
            refs = setup(Path(temp), args.tool, width, height)
            modes = [[], ["--keep-pair"]]
            for order in [modes, reversed(modes)]:
                for mode in order:
                    trial(args.tool, Path(temp), width, height, refs, mode, args.rounds)
