"""Repeat the local cross-feature regression suite without remote inputs."""

import argparse
import hashlib
import json
import os
import re
import select
import shutil
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def validate(output, suite):
    if suite == "node":
        counts = dict(
            re.findall(
                r"^ℹ (tests|pass|fail|skipped|cancelled|todo) (\d+)$",
                output,
                re.MULTILINE,
            )
        )
        if not int(counts.get("tests", 0)) or counts.get("tests") != counts.get("pass"):
            raise ValueError(f"Incomplete Node tests {counts}")
        return int(counts["pass"])
    if suite == "python":
        count = re.search(r"^Ran (\d+) tests? in ", output, re.MULTILINE)
        if (
            not count
            or not int(count[1])
            or not re.search(r"^OK$", output[count.end() :], re.MULTILINE)
        ):
            raise ValueError("Missing or incomplete unittest result")
        return int(count[1])
    if not output.strip():
        raise ValueError("No evidence from command")
    return None


@contextmanager
def editor_display(env):
    if env.get("DISPLAY"):
        yield env
        return
    binary = env.get("XVFB") or shutil.which("Xvfb")
    if not binary:
        raise ValueError("Set DISPLAY or XVFB for the Tk camera test")
    with subprocess.Popen(
        [binary, "-displayfd", "1", "-nolisten", "tcp", "-screen", "0", "1280x800x24"],
        stdout=subprocess.PIPE,
    ) as server:
        try:
            if not select.select([server.stdout], [], [], 10)[0]:
                raise ValueError("Xvfb did not announce a display")
            number = server.stdout.readline().strip()
            if not number.isdigit():
                raise ValueError("Xvfb did not start")
            yield dict(env, DISPLAY=":" + number.decode())
        finally:
            server.terminate()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--viewport", type=Path, help="Blood viewport binary")
    parser.add_argument("--hardware", action="store_true")
    parser.add_argument(
        "--river", type=Path, action="append", default=[], help="Local waterfall pack"
    )
    parser.add_argument(
        "--compare", nargs=3, type=Path, metavar=("NEW", "OLD", "INCOMPATIBLE")
    )
    parser.add_argument(
        "--witness",
        nargs=2,
        type=Path,
        action="append",
        default=[],
        metavar=("DIRECTORY", "JSON"),
    )
    args = parser.parse_args()
    if args.hardware and not args.viewport:
        parser.error("--hardware needs --viewport")
    if not all(os.getenv(key) for key in ("CHROME", "PLAYER")):
        parser.error("Set CHROME and PLAYER")
    python = os.environ.get("PY", sys.executable)
    env = dict(os.environ, PY=python, PYTHONDONTWRITEBYTECODE="1", NO_COLOR="1")
    report = {
        "player": digest(env["PLAYER"]),
        "wasm": digest(ROOT / "experiments/living/lifeblood/life.wasm"),
        "river": [digest(p) for p in args.river],
        "compare": [digest(p) for p in (args.compare or [])],
        "witness": [digest(p) for _, p in args.witness],
        "results": [],
    }
    if args.viewport:
        report["viewport"] = digest(args.viewport)

    def run(name, command, suite=None, runtime=env):
        print(name, file=sys.stderr, flush=True)
        start = time.monotonic()
        result = subprocess.run(
            command,
            env=runtime,
            cwd=ROOT,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=900,
            check=False,
        )
        try:
            if result.returncode:
                raise ValueError(f"{name} exited {result.returncode}")
            count = validate(result.stdout, suite)
        except ValueError:
            print(result.stdout[-5000:], file=sys.stderr)
            raise
        evidence = result.stdout.strip()
        if name == "studio/maps/check_editor.cjs":
            marker = "Map room tilt, history, ZIP and Light desk passed"
            if marker not in evidence:
                raise ValueError("Missing Map room completion")
            evidence = marker
        if evidence.startswith("{") and evidence.endswith("}"):
            try:
                evidence = json.loads(evidence)
            except ValueError:
                pass
        if suite:
            evidence = count
        report["results"].append(
            {
                "name": name,
                "tests": count,
                "seconds": round(time.monotonic() - start, 3),
                "evidence": evidence,
            }
        )

    tests = []
    for pattern in (
        "experiments/living/*.test.mjs",
        "experiments/living/*/*.test.mjs",
        "experiments/applications/*/*.test.mjs",
        "experiments/applications/game/gate/*.test.mjs",
        "experiments/predict/selective.test.mjs",
        "experiments/predict/pin-guide.test.mjs",
        "experiments/signals/current-edit.test.mjs",
        "studio/light/*.test.mjs",
        "studio/maps/*.test.mjs",
        "studio/reveal/*.test.mjs",
        "studio/current/*.test.mjs",
        "studio/spatial/*.test.mjs",
        "studio/serve.test.mjs",
        "sdk/limits/*.test.mjs",
        "sdk/tiles/*.test.mjs",
    ):
        found = sorted(ROOT.glob(pattern))
        if not found:
            raise ValueError("Missing tests " + pattern)
        tests.extend(found)
    run(
        "Editor, clocks, light, applications and motion",
        ["node", "--test", "--test-isolation=none", "--test-reporter=spec", *tests],
        "node",
    )
    for folder in (
        "studio/maps",
        "studio/ember",
        "studio/trail",
        "studio/spatial",
        "blood-native/transport",
        "assurance/display",
    ):
        command = [python, "-m", "unittest", "discover", "-s", folder]
        if folder == "studio/spatial":
            with editor_display(env) as window:
                run(folder, command, "python", window)
        else:
            run(folder, command, "python")
    run("Daylight oracle", [python, "assurance/river/check_daylight.py"], "python")
    run("Outline oracle", [python, "assurance/river/check_outline.py"], "python")
    run("Contact paths", [python, "assurance/river/check_contacts.py"], "python")
    run("Moving contact detail", [python, "assurance/river/check_follow.py"], "python")
    run("Boundary solver", [python, "experiments/signals/falls_edges_test.py"], "python")
    run("Duration solver", [python, "experiments/signals/falls_dwell_test.py"], "python")
    run("Tracked crest", [python, "experiments/signals/falls_crest_test.py"], "python")
    run("Moving joins", [python, "experiments/signals/falls_join_test.py"], "python")
    run("Reading edition", [python, "sdk/tiles/reading_test.py"], "python")
    run("Bank light", [python, "experiments/signals/falls_bank_test.py"], "python")
    run(
        "Native rejection controls", [python, "blood-native/negative.py", env["PLAYER"]]
    )
    for script in (
        "experiments/living/check.cjs",
        "experiments/living/direct-check.cjs",
        "experiments/living/journal-check.mjs",
        "experiments/living/recovery-check.cjs",
        "experiments/applications/game/gate/check.mjs",
        "studio/reveal/check.mjs",
        "studio/reveal/check-editions.mjs",
        "studio/maps/check_editor.cjs",
        "experiments/applications/game/gate/check-author.mjs",
    ):
        run(script, ["node", script])
    if args.viewport:
        binary = args.viewport.resolve()
        run("Native viewport", [python, "assurance/viewport/check.py", binary])
        run(
            "Software texture", ["node", "assurance/viewport/texture-check.mjs", binary]
        )
        run("Upload budgets", [python, "assurance/viewport/joins.py", binary])
        run("Software joins", ["node", "assurance/viewport/texture-check.mjs", binary, "--joins"])
        if args.hardware:
            run("Hardware joins", ["node", "assurance/viewport/texture-check.mjs", binary, "--joins", "--hardware"])
            run(
                "Hardware texture",
                ["node", "assurance/viewport/texture-check.mjs", binary, "--hardware"],
            )
    for i, pack in enumerate(args.river):
        run(
            f"River timing {i + 1}",
            ["node", "studio/current/check.mjs", pack.resolve()],
        )
        run(
            f"Local river {i + 1}",
            [python, "blood-native/transport/check_viewer.py", pack.resolve()],
        )
    for i, (folder, witness) in enumerate(args.witness):
        run(
            f"Edge witnesses {i + 1}",
            [
                "node",
                "experiments/signals/check-witness.mjs",
                folder.resolve(),
                witness.resolve(),
            ],
        )
    if args.compare:
        run(
            "Two editions",
            [
                "node",
                "studio/current/compare-check.mjs",
                *(p.resolve() for p in args.compare),
            ],
        )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
