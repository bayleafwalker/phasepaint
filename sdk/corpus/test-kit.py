"""Exercise the extracted archive and force comparisons to fail individually."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile


def run(root, *opts, failure=None, mode="pixels"):
    operation = {"cameras":["--request"], "pixels":["--request"], "frame":["--inspect","--from"],
                 "playback":["--inspect-playback","--from"], "fit":["--fit","--from"]}[mode]
    cmd = [sys.executable, "-B", "check.py", *opts, "--compare", mode, "--",
           str(Path("sdk/native/out/mole").resolve()), "{painting}", *operation, "{request}"]
    if mode == "fit":
        cmd.extend(["--output-bytes", "4096"])
    p = subprocess.run(cmd, cwd=root, capture_output=True, text=True, timeout=120)
    if not failure:
        if p.returncode:
            raise RuntimeError(p.stderr)
        print(p.stdout.strip())
    elif p.returncode != 1 or failure not in p.stderr:
        raise RuntimeError(f"expected {failure}, got {p.returncode} {p.stdout} {p.stderr}")
    else:
        print("Detected", failure)


with tempfile.TemporaryDirectory() as work:
    # Only use a local archive created by build.py.
    with zipfile.ZipFile(sys.argv[1]) as archive:
        archive.extractall(work)
    root = Path(work)/"phasepaint-v2"
    run(root)
    timed = root/"timed.json"
    if timed.exists():
        cmd = [sys.executable, "-B", root/"check-timed.py", "sdk/native/out/mole",
               "{painting}", "--take", "{take}", "{us}"]
        subprocess.run(cmd, check=True)
        original = timed.read_bytes()
        for case, reason in [('order', 'incomplete or reordered timed cases'),
                             ('events', 'incorrect events'), ('time', 'incorrect frame')]:
            rows = json.loads(original)
            if case == 'order':
                rows.reverse()
            elif case == 'events':
                rows[0]['events'].append('invented')
            else:
                rows[0]['us'] = '1'
            timed.write_text(json.dumps(rows))
            failure = subprocess.run(cmd, capture_output=True, text=True)
            if failure.returncode != 1 or reason not in failure.stderr:
                raise RuntimeError(f"expected {reason}, got {failure.stderr}")
            print("Detected", reason)
        timed.write_bytes(original)
    grid = root/"grid.json"
    if grid.exists():
        cmd = [sys.executable, "-B", root/"check-grid.py", "sdk/native/out/mole"]
        subprocess.run(cmd, check=True)
        original = grid.read_bytes()
        for key, reason in [('rgba256','compact pixels mismatch'), ('work','compact work mismatch'),
                            ('fit','compact fit mismatch'), ('request256','damaged compact input'),
                            ('reject','wrong compact refusal'), ('name','missing or reordered compact case')]:
            doc = json.loads(original)
            if key == 'work':
                doc[0][key]['gridStrips'] += 1
            else:
                doc[0][key] = '00'
            grid.write_text(json.dumps(doc))
            failure = subprocess.run(cmd, capture_output=True, text=True)
            if failure.returncode != 1 or reason not in failure.stderr:
                raise RuntimeError(f"expected {reason}, got {failure.stderr}")
            print("Detected", reason)
        grid.write_bytes(original)
    regions = root/"regions.json"
    if regions.exists():
        subprocess.run([sys.executable, "-B", "sdk/independent/test-regions.py", root], check=True)
        cmd = [sys.executable, "-B", root/"check-regions.py", "sdk/native/out/mole"]
        subprocess.run(cmd, check=True)
        original = regions.read_bytes()
        for field in ("cut256", "rgba256", "request256"):
            doc = json.loads(original)
            doc["cases"][0][field] = "0"*64
            regions.write_text(json.dumps(doc))
            failure = subprocess.run(cmd, capture_output=True, text=True)
            reason = {"cut256":"water cut failed", "rgba256":"water pixels failed",
                      "request256":"damaged regional request"}[field]
            if failure.returncode != 1 or reason not in failure.stderr:
                raise RuntimeError(f"expected {reason}, got {failure.stderr}")
            print("Detected", reason)
        regions.write_bytes(original)
    cameras = root/"cameras.json"
    if cameras.exists():
        run(root, mode="cameras")
        original = cameras.read_bytes()
        rows = json.loads(original)
        for key, value, reason in [
                ("rgba256", "0"*64, "camera pixels differ"),
                ("width", 99, "unexpected camera output length"),
                ("step", 8, "incomplete or reordered camera paths"),
                ("inputs", ["0"*64]*2, "damaged corpus input")]:
            changed = json.loads(original)
            changed[0][key] = value
            cameras.write_text(json.dumps(changed))
            run(root, mode="cameras", failure=reason)
        cameras.write_text(json.dumps(rows[:-1]))
        run(root, mode="cameras", failure="incomplete or reordered camera paths")
        cameras.write_bytes(original)
        run(root, "--format", "QFP1", mode="cameras")
        run(root, "--format", "PN01", mode="cameras", failure="camera paths require QFP1")
    # Verify that file errors cannot stand in for malformed requests or media.
    absent = root/"missing"
    short = root/"truncated"
    short.write_bytes(b"PP01")
    valid = root/"LFB1.pp"
    for painting, request, status in [(absent, short, 1), (valid, absent, 1),
                                      (short, absent, 3), (valid, short, 2)]:
        for cmd in (["sdk/native/out/mole", painting, "--request", request],
                    [sys.executable, "-B", "sdk/independent/request.py", painting, request]):
            result = subprocess.run(cmd, capture_output=True, timeout=30)
            if result.returncode != status or result.stdout:
                raise RuntimeError(f"{cmd}: expected {status}, got {result.returncode}")
    print("Eight file and input failure classifications passed")
    manifest = root/"cases.json"
    cases = json.loads(manifest.read_text())
    if "fit" in cases[0]:
        for mode in ("frame", "playback", "fit"):
            run(root, mode=mode)
            changed = json.loads(manifest.read_text())
            if mode == "fit":
                changed[0]["fit"] = "00"
            else:
                changed[0][mode]["outputBytes"] += 1
            manifest.write_text(json.dumps(changed))
            run(root, mode=mode, failure="fitted PR01 mismatch" if mode == "fit" else mode+" work mismatch")
            manifest.write_text(json.dumps(cases))
    bad = next(row for row in cases if row.get("stage") == "media")
    request = root/bad["request"]
    saved = request.read_bytes()
    request.write_bytes(saved[:-1])
    run(root, failure="damaged corpus input")
    request.write_bytes(saved)
    bad.pop("stage")
    manifest.write_text(json.dumps(cases))
    run(root, failure="expected exit 2")
    bad["stage"] = "media"
    first = cases[0]
    pixel = root/first["pixels"]
    original = pixel.read_bytes()
    pixel.write_bytes(bytes([original[0]^1])+original[1:])
    run(root, failure="(0,0) R expected")
    pixel.write_bytes(original[:-1])
    run(root, failure="damaged reference, expected 30140 bytes")
    pixel.write_bytes(original)
    first["events"].append("unexpected")
    manifest.write_text(json.dumps(cases))
    run(root, failure="event mismatch")
    first["events"].pop()
    first["reject"] = "false negative"
    manifest.write_text(json.dumps(cases))
    run(root, failure="expected exit 2")
    first.pop("reject")
    manifest.write_text(json.dumps(cases[:1]))
    run(root, failure="unexpected corpus coverage")
    manifest.write_text(json.dumps(cases+[first]))
    run(root, failure="duplicate request")
