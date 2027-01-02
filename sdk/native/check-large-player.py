"""The desktop player against assurance/large. check-large.py loads this."""
import gzip
import subprocess
import sys
from pathlib import Path

import lfb1
import vectors

ROOT = Path(__file__).resolve().parents[2]


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def check(player, folder, answers, refused, package):
    def run(*args, data=b""):
        return subprocess.run([player, *map(str, args)], input=data, capture_output=True, timeout=900)

    def out(*args, data=b""):
        done = run(*args, data=data)
        require(done.returncode == 0, f"player {args}: exit {done.returncode} {done.stderr.decode()}")
        return done.stdout

    clocks = [d["id"] for d in answers["drivers"]]
    for name, entry in answers["files"].items():
        raw = (folder / f"{name}.lfb").read_bytes()
        p = lfb1.decode(raw)
        compiled = out("--compile", answers["hz"], data=(folder / f"{name}.json").read_bytes())
        require(gzip.decompress(compiled) == raw, f"{name}: --compile wrote other bytes")
        packed = folder / f"{name}.delta.phasepaint"
        packed.write_bytes(gzip.compress((folder / f"{name}.lfd").read_bytes(), 6, mtime=0))
        delta = (folder / f"{name}.lfd").read_bytes()
        # The other forms the library opens, each under the same answers.
        forms = {"raw.lfb": raw, "raw.lfd": delta,
                 "pp01": package(raw, clocks), "pp01.gz": package(packed.read_bytes(), clocks)}
        paths = [folder / f"{name}.phasepaint", packed]
        for suffix, data in forms.items():
            paths.append(folder / f"{name}.player.{suffix}")
            paths[-1].write_bytes(data)
        for path in paths:
            for view in entry["views"]:
                sample = int(view.get("sample", 0))
                shape = [*view["crop"], *view["size"], sum(1 << i for i in view.get("hidden", ()))]
                turns = [x for pair in p.resolve(sample, phases=view.get("phases")) for x in pair]
                # Samples past 53 bits go in as the turns they stand for.
                if "phases" in view or sample >= 1 << 53 or view.get("hidden"):
                    rgba = out(path, "--draw-phases", "demo", *turns, "--view", *shape)
                    events = out(path, "--events-phases", "demo", *turns)
                else:
                    rgba = out(path, "--seek", "demo", sample, *shape)
                    events = out(path, "--events", "demo", sample)
                require(vectors.sha(rgba) == view["rgba"], f"player {path.name}: wrong pixels for {view}")
                require(events.decode().split() == view["events"], f"player {path.name}: events for {view}")
            out(path, "--check")
            out(path, "--check", "demo", 7)
            if p.width <= 4096 and p.height <= 4096 and p.width * p.height <= 4_194_304:
                require(out(path, "--seek", "demo", 5) == p.draw(5), f"player {path.name}: whole frame")
            else:
                done = run(path, "--seek", "demo", 5)
                require(done.returncode == 1 and b"larger than this host" in done.stderr and not done.stdout,
                        f"player {path.name}: offered a whole frame")
        # The stack under a cell at the far corner, against the reference.
        corner = (p.width - 1, p.height - 1)
        words = out(folder / f"{name}.phasepaint", "--stack-phases", "demo", *corner,
                    *[x for pair in p.resolve(3) for x in pair])
        require(int.from_bytes(words, "little") == p.stack(*corner, 3), f"{name}: stack at the far corner")
        print("player", name, "matches", flush=True)
    for why, path in refused:
        data = path.read_bytes()
        files = [path]
        # A damaged bare program is refused inside gzip too.
        if data[:4] in (b"LFB2", b"LFD2", b"LFD1"):
            files.append(folder / "refused.phasepaint")
            files[-1].write_bytes(gzip.compress(data, 6, mtime=0))
        for file in files:
            done = run(file, "--events", "demo", 0)
            require(done.returncode == 1 and not done.stdout and done.stderr,
                    f"player accepted {why}: {done.returncode} {done.stderr.decode()}")
    scene = folder / "street.scene.json"
    scene.write_bytes((folder / "street.json").read_bytes())
    require(b"is not a finished painting" in run(scene, "--events", "demo", 0).stderr, "player: a scene's message")
    print("player refused", len(refused), "damaged files")
    plate_forms(run, out, folder, package)


def plate_forms(run, out, folder, package):
    """LFB1 and LFD1 in every form, against the gzip painting."""
    source = ROOT / "experiments/living/lifeblood/programs/north-mole.qfp.gz"
    raw = gzip.decompress(source.read_bytes())
    subprocess.run([sys.executable, "-B", ROOT / "blood-native/transport/lfd.py", "pack",
                    source, folder / "mole.lfd.gz"], check=True, capture_output=True)
    packed = (folder / "mole.lfd.gz").read_bytes()
    forms = {"raw.lfb": raw, "raw.lfd": gzip.decompress(packed), "lfd.gz": packed,
             "pp01": package(raw, ["turn", "swell"]), "pp01.gz": package(packed, ["turn", "swell"])}
    require(gzip.decompress(packed)[:4] == b"LFD1", "lfd.py did not write LFD1")
    want = out(source, "--seek", "demo", 288), out(source, "--events", "demo", 288)
    for suffix, data in forms.items():
        path = folder / f"mole.{suffix}"
        path.write_bytes(data)
        require((out(path, "--seek", "demo", 288), out(path, "--events", "demo", 288)) == want,
                f"player {path.name}: other pixels or events")
        out(path, "--check")
    print("player opens every form of an LFB1 painting")
