"""Compare a trusted local decoder's output with the extracted reference files."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def check(root, command, profile=None, compare="pixels"):
    cases = json.loads((root / "cases.json").read_text(encoding="utf-8"))
    counts = {}
    required = {key: [7, 4 if key.startswith("QFP") else 6, 6]
                for key in ("LFB1", "LFD1", "PN01", "QFP1", "QFP2")}
    if len(set(case["request"] for case in cases)) != len(cases):
        raise ValueError("duplicate request")
    if not all(token in command for token in ("{painting}", "{request}")):
        raise ValueError("supply both {painting} and {request} arguments")
    for case in cases:
        key = case["format"]
        if profile and key != profile:
            continue
        paths = {f"{{{field}}}": str(root / case[field]) for field in ("painting", "request")}
        if any(Path(case[field]).name != case[field] for field in ("painting", "request")):
            raise ValueError("invalid input path")
        if [hashlib.sha256(Path(path).read_bytes()).hexdigest() for path in paths.values()] != case["inputs"]:
            raise ValueError(f"{case['request']}: damaged corpus input")
        proc = subprocess.run([paths.get(arg, arg) for arg in command], stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=30)
        name = case["request"]
        media = case.get("stage") == "media"
        if "reject" in case:
            expected_status = 3 if media else 2
            if proc.returncode != expected_status or proc.stdout:
                raise ValueError(f"{name}: expected exit {expected_status} and no pixels for {case['reject']}, "
                                 f"got exit {proc.returncode} and {len(proc.stdout)} bytes")
        else:
            if proc.returncode:
                raise ValueError(f"{name}: unexpected exit {proc.returncode}, {proc.stderr[:200]!r}")
            if compare == "fit":
                if proc.stdout.hex() != case["fit"]:
                    raise ValueError(f"{name}: fitted PR01 mismatch")
            elif compare in ("frame", "playback"):
                result = json.loads(proc.stdout)
                if isinstance(result, dict):
                    result = result.get("work", result)
                expected = case[compare]
                if (not isinstance(result, dict) or result != expected or
                        any(type(result[k]) is not type(v) for k,v in expected.items())):
                    raise ValueError(f"{name}: {compare} work mismatch")
            else:
                expected = (root / case["pixels"]).read_bytes()
                size = 4 * case["width"] * case["height"]
                if len(expected) != size:
                    raise ValueError(f"{name}: damaged reference, expected {size} bytes, got {len(expected)}")
                if len(proc.stdout) != size:
                    raise ValueError(f"{name}: expected {len(expected)} bytes, got {len(proc.stdout)}")
                if expected != proc.stdout:
                    i = next(i for i, b in enumerate(expected) if b != proc.stdout[i])
                    y, x = divmod(i // 4, case["width"])
                    raise ValueError(f"{name}: ({x},{y}) {'RGBA'[i%4]} expected {expected[i]}, got {proc.stdout[i]}")
                if proc.stderr != ''.join(e+'\n' for e in case["events"]).encode():
                    raise ValueError(f"{name}: event mismatch, got {proc.stderr[:200]!r}")
        pair = counts.setdefault(key, [0, 0, 0])
        pair[2 if media else int("reject" in case)] += 1
    if counts != ({profile: required[profile]} if profile else required):
        raise ValueError("unexpected corpus coverage")
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", choices=["pixels","frame","playback","fit"], default="pixels")
    parser.add_argument("--format", choices=["LFB1", "LFD1", "QFP1", "QFP2", "PN01"])
    parser.add_argument("command", nargs="+")
    args = parser.parse_args()
    try:
        counts = check(Path(__file__).resolve().parent, args.command, args.format, args.compare)
    except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
        sys.exit(str(exc))
    print(json.dumps({"passed": counts}, sort_keys=True))
