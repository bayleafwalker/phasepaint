"""Compare ordinary and kind-6 QFP2 sizes on the same deterministic fits.

Run with the project toolchain from the repository root:
    python experiments/directions/compare_sizes.py --player "$PLAYER"
"""
import argparse
import gzip
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

SIGNALS = Path(__file__).resolve().parents[1] / "signals"
sys.path.insert(0, str(SIGNALS))
from convert import decode, fit, lower, pack, render, rgba, expand, shared, T
from check import examples


def blocks(blob):
    """Return QFP2 blocks, rejecting malformed framing."""
    raw = gzip.decompress(blob)
    if len(raw) < 8 or raw[:4] != b"QFP2":
        raise ValueError("not a QFP2 stream")
    count = struct.unpack_from("<I", raw, 4)[0]
    out, pos = [], 8
    for _ in range(count):
        if pos + 8 > len(raw):
            raise ValueError("truncated block header")
        kind, words = struct.unpack_from("<II", raw, pos)
        pos += 8
        # Kind 6 declares the expanded word count but stores only source+rotation.
        size = 8 if kind == 6 else words * (2 if kind == 2 else 4)
        if pos + size > len(raw):
            raise ValueError("truncated block payload")
        out.append((kind, raw[pos:pos + size]))
        pos += size
    if pos != len(raw):
        raise ValueError("trailing QFP2 bytes")
    return raw, out


def breakdown(blob):
    raw, parsed = blocks(blob)
    if not parsed or parsed[0][0] != 0:
        raise ValueError("missing QFP1 surface block")
    delta = addresses = dictionary = references = tracks = 0
    i = 1
    while i < len(parsed) and parsed[i][0] == 0 and len(parsed[i][1]) == 12:
        tracks += 1
        i += 1
        if i >= len(parsed) or parsed[i][0] != 5:
            raise ValueError("track missing delta-offset block")
        delta += len(parsed[i][1]); i += 1
        if i >= len(parsed) or parsed[i][0] != 2:
            raise ValueError("track missing address block")
        addresses += len(parsed[i][1]); i += 1
        if i >= len(parsed):
            raise ValueError("track missing dictionary or reference")
        kind, payload = parsed[i]
        if kind == 0:
            # The final 384 u32 step schedule accompanies the table in kind 0.
            dictionary += max(0, len(payload) - T * 4)
        elif kind == 6:
            references += len(payload)
        else:
            raise ValueError("track missing dictionary or kind-6 reference")
        i += 1
    if i != len(parsed) - 1 or parsed[i][0] != 0 or parsed[i][1] != bytes(T * 4):
        raise ValueError("missing QFP2 end block")
    return {"file": len(blob), "stream": len(raw), "tracks": tracks,
            "delta": delta, "addresses": addresses, "dictionary": dictionary,
            "references": references}


def run(player=None):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        clip = root / "control.mkv"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=344x144:rate=24:duration=4", "-c:v", "ffv1",
                        str(clip)], check=True)
        sources = [("bar", next(v for k, v in examples() if k == "bar")),
                   ("mixed", decode(clip, 4))]
        results = []
        for name, traces in sources:
            configs = [(2, 16), (2, 96), (2, 384)] if name == "bar" else [
                (16, 16), (16, 96), (16, 384), (48, 16), (48, 96)]
            for curves, phases in configs:
                raw = fit(traces, curves, phases=phases, raw=True)
                model = lower(*raw, phases)
                ordinary = pack(*model)
                shared_blob = shared(*raw, phases)
                a, b = breakdown(ordinary), breakdown(shared_blob)
                if player:
                    expected = render(*model)
                    for label, blob in (("ordinary", ordinary), ("kind6", shared_blob)):
                        (root / "demo.qfp.gz").write_bytes(blob)
                        for tick in (0, 37, 191, 383, 10**12):
                            got = subprocess.check_output(
                                [player, "--seek", "demo", str(tick)],
                                env={**os.environ, "PP_PACK_DIR": str(root)})
                            want = rgba(expand(expected[:, tick % T]))
                            if got != want:
                                raise AssertionError(f"native mismatch: {name} {curves}/{phases} {label} tick={tick}")
                row = {"source": name, "curves": curves, "phases": phases,
                       "ordinary": a, "kind6": b}
                results.append(row)
                print(row, flush=True)

        if player:
            # Deliberately negative native control: corrupt a kind-6 source
            # index and require the reader to reject the pack.
            shared_blob = shared(*fit(sources[1][1], 16, phases=96, raw=True), 96)
            raw, parsed = blocks(shared_blob)
            pos = 8
            damaged = bytearray(raw)
            for kind, payload in parsed:
                pos += 8
                if kind == 6:
                    struct.pack_into("<I", damaged, pos, 0xFFFFFFFF)
                    break
                pos += len(payload)
            else:
                raise AssertionError("negative control needs a kind-6 block")
            (root / "demo.qfp.gz").write_bytes(gzip.compress(damaged, compresslevel=6, mtime=0))
            rejected = subprocess.run([player, "--seek", "demo", "0"],
                                      env={**os.environ, "PP_PACK_DIR": str(root)},
                                      capture_output=True)
            if rejected.returncode == 0:
                raise AssertionError("native reader accepted an invalid kind-6 source")
            print({"negative": "native rejected out-of-range kind-6 source"})

        # Deliberate negative: the declared candidate cap must fail closed.
        mixed = sources[1][1]
        try:
            fit(mixed, 48, phases=384, raw=True)
        except ValueError as exc:
            if "16384" not in str(exc):
                raise
            print({"negative": "48x384 rejected at fitter cap", "reason": str(exc)})
        else:
            raise AssertionError("over-budget dictionary was accepted")
        return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player")
    args = parser.parse_args()
    run(args.player)
