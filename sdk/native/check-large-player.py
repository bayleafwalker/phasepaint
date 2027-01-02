"""The desktop player against assurance/large. check-large.py loads this."""
import gzip
import subprocess

import lfb1
import vectors


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def check(player, folder, answers, refused):
    def run(*args, data=b""):
        return subprocess.run([player, *map(str, args)], input=data, capture_output=True, timeout=900)

    def out(*args, data=b""):
        done = run(*args, data=data)
        require(done.returncode == 0, f"player {args}: exit {done.returncode} {done.stderr.decode()}")
        return done.stdout

    for name, entry in answers["files"].items():
        raw = (folder / f"{name}.lfb").read_bytes()
        p = lfb1.decode(raw)
        compiled = out("--compile", answers["hz"], data=(folder / f"{name}.json").read_bytes())
        require(gzip.decompress(compiled) == raw, f"{name}: --compile wrote other bytes")
        packed = folder / f"{name}.delta.phasepaint"
        packed.write_bytes(gzip.compress((folder / f"{name}.lfd").read_bytes(), 6, mtime=0))
        for path in (folder / f"{name}.phasepaint", packed):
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
        wrapped = folder / "refused.phasepaint"
        wrapped.write_bytes(data if data[:2] == b"\x1f\x8b" else gzip.compress(data, 6, mtime=0))
        done = run(wrapped, "--events", "demo", 0)
        require(done.returncode == 1 and not done.stdout, f"player accepted {why}: {done.returncode}")
    print("player refused", len(refused), "damaged files")
