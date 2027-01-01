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


def setup(work, tool, w, h, files=sources):
    rows, views, references = [], [], []
    for i, source in enumerate(files):
        wire = (root / source).read_bytes()
        path = work / f"{i}.pp"
        path.write_bytes(wire)
        info = json.loads(subprocess.check_output([tool, path, "--inspect"]))
        view = subprocess.check_output([tool, path, "--save", "--view", "0", "0",
                                        str(info["width"]), str(info["height"]), str(w), str(h)])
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
    timings = {f"{i} {op}": [] for i in range(2) for op in ("switch", "repeat")}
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
                            timings[str(i) + (" repeat" if sample else " switch")].append((end-before)/1e6)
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


def pressure(tool, work):
    """The standalone musl x86-64 build needs about 31 MiB RSS for one full view."""
    w, h = 1720, 720
    refs = setup(work, tool, w, h)
    command = [tool, "--collection", work, work / "start.json", "--stream", str(w*h), "--keep-pair", "--save"]
    def limited(cap):
        return ["prlimit", f"--as={cap << 20}", "--", *command]

    failed = subprocess.run(limited(4), input=struct.pack("<BQ", 0, 0), capture_output=True, timeout=10)
    if failed.returncode != 1 or failed.stdout:
        raise RuntimeError("expected memory refusal with no partial output")
    for cap in (40, 48, 52, 96):
        with subprocess.Popen(limited(cap), stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
            def send(i, value):
                p.stdin.write(struct.pack("<BQ", i, value))
                p.stdin.flush()
                return p.stdout.readline()
            def frame(i, sample):
                if send(i, sample) != b"1720 720\n" or p.stdout.read(w*h*4) != refs[i][sample]:
                    raise RuntimeError(f"failed reply at {cap} MiB, member {i}, sample {sample}")
            def control(mode, expected):
                result = send(255, mode)
                if result != expected:
                    raise RuntimeError(f"{cap} MiB cache status {result!r} != {expected!r}")
            def rss():
                return int(next(line for line in Path(f"/proc/{p.pid}/status").read_text().splitlines()
                                if line.startswith("VmRSS:")).split()[1])
            try:
                for k in range(4):
                    frame(0, k%2)
                    frame(1, k%2)
                live = 2 if cap == 96 else 1
                control(2, f"cache 2 {live} {w*h*4}\n".encode())
                before = rss()
                control(1, b"cache 1 1 0\n")
                trimmed = rss()
                control(0, b"cache 1 0 0\n")
                idle = rss()
                if not idle < trimmed < before:
                    raise RuntimeError("resident memory did not fall after release")
                frame(0, 1)
                frame(1, 0)
                control(0, b"cache 1 0 0\n")
                p.stdin.close()
                saved = json.load(p.stdout)
                if p.wait(timeout=10) or saved["current"] != 1 or len(saved["views"]) != 2:
                    raise RuntimeError("incomplete checkpoint")
                for i, record in saved["views"]:
                    if struct.unpack_from("<Q", base64.b64decode(record), 12)[0] != 1-i:
                        raise RuntimeError("checkpoint lost seek")
                print(cap, "MiB limit, live", live, "RSS KiB before/trimmed/idle", before, trimmed, idle)
            finally:
                if p.poll() is None:
                    p.kill()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", type=Path)
    parser.add_argument("--rounds", default=10, type=int)
    parser.add_argument("--mixed", action="store_true", help="alternate indexed and panoramic paintings")
    parser.add_argument("--pressure", action="store_true", help="check the standalone Linux x86-64 package")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        if args.pressure:
            pressure(args.tool, Path(temp))
            raise SystemExit(0)
        files = sources
        if args.mixed:
            panorama = Path(temp) / "panorama.pn"
            panorama.write_bytes(subprocess.check_output(["node", "--input-type=module", "-e",
                "import {painting} from './sdk/panorama/painting.mjs'; process.stdout.write(painting())"], cwd=root))
            files = [sources[0], panorama]
        for width, height in [(344, 144), (1720, 720)]:
            refs = setup(Path(temp), args.tool, width, height, files)
            modes = [[], ["--keep-pair"]]
            for order in [modes, reversed(modes)]:
                for mode in order:
                    trial(args.tool, Path(temp), width, height, refs, mode, args.rounds)
