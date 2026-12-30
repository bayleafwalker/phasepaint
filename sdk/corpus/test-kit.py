"""Exercise the extracted archive and force comparisons to fail individually."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile


def run(root, *opts, failure=None):
    cmd = [sys.executable, "-B", "check.py", *opts, "--",
           str(Path("sdk/native/out/mole").resolve()), "{painting}", "--request", "{request}"]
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
    root = Path(work)/"phasepaint-v1"
    run(root)
    manifest = root/"cases.json"
    cases = json.loads(manifest.read_text())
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
