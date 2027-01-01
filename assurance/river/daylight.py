"""Measure all adjacent independent pose pairs under every River hours light."""

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "experiments/signals"))
from dwell import schedule, summarize
from falls import read, window
from falls_maps import prepare
from falls_review import interfaces
from path_profile import by_clock_pair, physical

sys.path.insert(0, str(ROOT / "blood-native/transport"))
from lfd import inflate, require, transform


def grade(values, module):
    """Use the actual Blood ink transform, batching unique RGB triples only."""
    unique, inverse = np.unique(values.reshape(-1, 3), axis=0, return_inverse=True)
    js = """
    const fs=require('node:fs')
    const {ink}=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
    const input=fs.readFileSync(0),out=Buffer.alloc(input.length*1024)
    for(let slot=0;slot<1024;slot++)
      for(let i=0;i<input.length;i+=3)
        out.writeUIntLE(ink(input.readUIntLE(i,3)|0xff000000,slot)&0xffffff,slot*input.length+i,3)
    fs.writeFileSync(1,out)
    """
    raw = subprocess.check_output(["node", "-e", js, module], input=unique.tobytes())
    table = np.frombuffer(raw, np.uint8).reshape(1024, -1, 3)
    if not np.array_equal(table[0], unique):
        raise ValueError("noon is not identity")
    return table, inverse.ravel()


def scan(left, right, a, b, module, *, shared=False):
    sizes = [len(v) for v in (left, right, a, b)]
    table, ids = grade(np.concatenate((left, right, a, b)), module)
    ids = ids.reshape(sum(sizes), -1)
    peak, failures, slots, seen = None, 0, 0, 0
    for slot, lookup in enumerate(table):
        x, y, u, v = np.split(
            lookup[ids].astype(np.float64).reshape(len(ids), -1), np.cumsum(sizes)[:-1]
        )
        cap = np.square(x - y).sum(axis=1).max()
        # Integer sums and products remain exact in double precision at this size.
        if shared:
            require(len(u) == len(v), "shared periods differ")
            energy = np.square(u - v).sum(1)
        else:
            energy = (u * u).sum(1)[:, None] + (v * v).sum(1) - 2 * (u @ v.T)
        over = int((energy > cap).sum())
        failures += over
        slots += bool(over)
        seen += energy.size
        if shared:
            i = j = energy.argmax()
        else:
            i, j = np.unravel_index(energy.argmax(), energy.shape)
        top = float(np.sqrt(energy.max() / u.shape[1]))
        src = float(np.sqrt(cap / u.shape[1]))
        if peak is None or top - src > peak[0]:
            peak = (top - src, slot, int(i), int(j), top, src)
            if np.square(u[i] - v[j]).sum() != energy.max():
                raise AssertionError("cross-product disagreement")
    return {
        "pairs": seen,
        "above": failures,
        "slots": slots,
        "worst": dict(zip(["margin", "slot", "a", "b", "output", "source"], peak)),
    }


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_ownership(blob, periods, regions):
    """Prove each dynamic span is driven by the reported owner and pose."""
    raw = inflate(blob)
    if raw[:4] == b"LFD1":
        raw = transform(raw, decode=True)
    else:
        transform(raw)  # Validate even poses never selected by a timeline.
    words = np.frombuffer(raw, "<u4")
    h, w = regions.shape
    require(
        words[1:5].tolist() == [w, h, 12, len(periods)] and words[6] == 0,
        "unexpected plate or clocks",
    )
    at = 8
    for period in periods:
        require(words[at : at + 3].tolist() == [period, 1, 0], "unexpected clock")
        at += 3
    # Prefix sums check all pixels of a run, including irregular interior
    # crossings where both ends of a run still belong to the same owner.
    outside = [np.r_[0, np.cumsum(regions.ravel() != i)] for i in range(len(periods))]
    for _ in range(int(words[5])):
        clock, poses = map(int, words[at + 1 : at + 3])
        end = int(words[at + 3 + poses])
        if clock != 64:
            require(poses == periods[clock], "wrong layer period")
            spans = words[at + 4 + poses : end].reshape(-1, 2)
            a, b = spans.T
            start = (a // 1720) * w + a % 1720
            stop = start + (b - a)
            bad = outside[clock]
            require(np.all(bad[start] == bad[stop]), "span outside ownership map")
        at = end


def ownership(folder, info, clip):
    primary = info["primary"]
    regions = None
    count = max(primary) + 63  # Original exports without maps used --search 62.
    if "maps" in info:
        hashes = info["maps"]["digests"]
        for name in ("binding.json", "owners.png", "hold.png", "anchors.png"):
            if name == "anchors.png" and name not in hashes:
                continue
            path = folder / name
            require(
                path.stat().st_size <= 8_388_608
                and digest(path.read_bytes()) == hashes[name],
                "map digest mismatch",
            )
        count = json.loads((folder / "binding.json").read_text())["searchSamples"]
        require(
            type(count) is int and max(primary) + 2 <= count <= len(clip),
            "invalid search window",
        )
        regions, _, _, _ = prepare(clip, count, 12, None, len(primary), folder)
    at, regions, _ = window(clip[:count], primary, len(clip), regions)
    require(
        at == info["startSample"]
        and digest(clip[at : at + max(primary)]) == info["sha256"],
        "wrong clip or source window",
    )
    return clip[at : at + min(primary)], regions


def camera_samples(info, clip, limit="played"):
    """Clip samples that set the contrast allowed at a cut.

    The limit is the strongest contrast the recording shows there, so it needs
    every sample the painting can show. "first" is the limit published before
    LIMIT.md: the first passage alone, which rejects the recording itself.
    """
    at, primary = info["startSample"], info["primary"]
    if limit == "first":
        return np.arange(at, at + min(primary))
    require(limit == "played", "unknown limit")
    keep = np.zeros(len(clip), bool)
    whole = [{"spans": [[at, at + max(primary)]]}]
    for passage in info.get("passages", whole):
        for a, b in passage["spans"]:
            require(0 <= a < b <= len(clip), "invalid passage")
            keep[a:b] = True
    return np.flatnonzero(keep)


def individual(left, right, a, b, module, playback=None, *, shared=False):
    """Peak contrast of each edge at each light for independently held poses."""
    if playback is not None:
        slots_at, first, second = playback.T
        excess = np.empty((len(playback), left.shape[1]))
    sizes = [len(v) for v in (left, right, a, b)]
    table, ids = grade(np.concatenate((left, right, a, b)), module)
    x, y, u, v = np.split(ids.reshape(sum(sizes), -1), np.cumsum(sizes)[:-1])
    worst = None
    affected = slots = 0
    for edge in range(x.shape[1]):

        def energy(i, j):
            diff = table[:, i].astype(np.int32) - table[:, j]
            return np.einsum("ijk,ijk->ij", diff, diff)

        source = energy(x[:, edge], y[:, edge])
        if shared:
            require(len(u) == len(v), "shared periods differ")
            l, r = u[:, edge], v[:, edge]
        else:
            l, li = np.unique(u[:, edge], return_index=True)
            r, ri = np.unique(v[:, edge], return_index=True)
        # One instance of each colour is enough for the peak. Chunk the
        # product so dense palettes do not multiply peak working memory.
        peak = np.full(1024, -1, np.int32)
        choice = np.zeros(1024, np.int32)
        total = len(l) if shared else len(l) * len(r)
        for start in range(0, total, 256):
            pairs = np.arange(start, min(start + 256, total))
            values = (
                energy(l[pairs], r[pairs])
                if shared
                else energy(l[pairs // len(r)], r[pairs % len(r)])
            )
            best = values.max(axis=1)
            change = best > peak
            choice[change] = start + values.argmax(axis=1)[change]
            peak[change] = best[change]
        limit = source.max(axis=1)
        if playback is not None:
            diff = (
                table[slots_at, u[first, edge]].astype(np.int32)
                - table[slots_at, v[second, edge]]
            )
            energy_at = np.einsum("ij,ij->i", diff, diff)
            excess[:, edge] = np.sqrt(energy_at / 3) - np.sqrt(limit[slots_at] / 3)
        over = peak > limit
        affected += int(over.any())
        slots += int(over.sum())
        margin = np.sqrt(peak / 3) - np.sqrt(limit / 3)
        slot = int(margin.argmax())
        if worst is None or margin[slot] > worst["margin"]:
            if shared:
                a_pose = b_pose = int(choice[slot])
            else:
                i, j = divmod(int(choice[slot]), len(r))
                a_pose, b_pose = int(li[i]), int(ri[j])
            worst = {
                "edge": edge,
                "margin": float(margin[slot]),
                "slot": slot,
                "a": a_pose,
                "b": b_pose,
                "camera": int(source[slot].argmax()),
                "output": float(np.sqrt(peak[slot] / 3)),
                "source": float(np.sqrt(limit[slot] / 3)),
            }
    result = {
        "edges": x.shape[1],
        "edgesAbove": affected,
        "gradesAbove": slots,
        "worst": worst,
    }

    if playback is not None:
        result["playback"] = summarize(excess > 0)
        result["playback"]["aboveFive"] = summarize(excess > 5)
        result["playback"]["sumPositive"] = float(excess.clip(min=0).sum())
    return result


def main(args):
    info = json.loads((args.folder / "report.json").read_text())
    blob = (args.folder / "demo.qfp.gz").read_bytes()
    require(digest(blob) == info["packSHA256"], "pack and report differ")
    periods, primary = info["periods"], info["primary"]
    require(
        [info["width"], info["height"], info["hz"], info["startMs"]]
        == [320, 180, 12, 0]
        and 2 <= len(primary) <= 5
        and all(type(n) is int and 1 <= n <= 384 for n in periods + primary)
        and 1 <= info["braidSamples"] <= 384,
        "unexpected River hours profile",
    )
    clip = read(args.source, 320, info["braidSamples"], 12, 0)
    require(digest(clip) == info["captureSHA256"], "wrong capture")
    ref, regions = ownership(args.folder, info, clip)
    target = physical(info, args.folder, regions)
    validate_ownership(blob, periods, target)
    borders = list(by_clock_pair(ref, regions, target))
    reported = info["trials"][info["selected"]]["interfaces"]
    require(
        borders
        and [
            (i + 1, j + 1, len(p), periods[i] * periods[j])
            for i, j, p, q in interfaces(ref, target)
        ]
        == [(*r["streams"], r["edges"], r["allPairs"]) for r in reported],
        "missing or incorrect moving interfaces",
    )

    def native(*cmd):
        return subprocess.check_output(
            [args.player, *cmd],
            env=dict(
                os.environ, PP_PACK_DIR=str(args.folder.resolve()), PP_EVENT_LOG=""
            ),
        )

    raw = native("--crop-stream", "demo", str(max(periods)))
    actual = np.frombuffer(raw, np.uint8).reshape(max(periods), 180 * 320, 4)[:, :, :3]
    samples = camera_samples(info, clip, args.limit)
    camera = clip[samples].reshape(len(samples), -1, 3)
    require(not args.dwell or args.individual, "dwell requires --individual")
    timeline = schedule(periods, args.module) if args.dwell else None
    results = []
    expected = 0
    for first, second, i, j, p, q in borders:
        expected += periods[i] * (1 if i == j else periods[j])
        row = (individual if args.individual else scan)(
            camera[:, p],
            camera[:, q],
            actual[: periods[i], p],
            actual[: periods[j], q],
            args.module,
            *([timeline[:, [0, i + 1, j + 1]]] if timeline is not None else []),
            shared=i == j,
        )
        row.update(
            streams=[int(first) + 1, int(second) + 1],
            edges=len(p),
            limit={"frames": args.limit, "samples": len(samples)},
        )
        if "sharedPaths" in info or "contactPaths" in info:
            row["clocks"] = [i + 1, j + 1]
        # Reconstruct the worst unaligned pair in one real player frame.
        # All other clocks take their last pose to exercise independence.
        ticks = [n - 1 for n in periods]
        ticks[i], ticks[j] = row["worst"]["a"], row["worst"]["b"]
        phases = [str(v) for pair in zip(ticks, periods) for v in pair]
        check = native("--draw-phases", "demo", *phases)
        pixels = np.frombuffer(check, np.uint8).reshape(180 * 320, 4)[:, :3]
        require(
            np.array_equal(pixels[p], actual[ticks[i], p])
            and np.array_equal(pixels[q], actual[ticks[j], q]),
            "independent native pose disagrees",
        )
        if args.individual:
            if args.dwell and (run := row["playback"]["longest"]):
                index = run["edge"]
                run["pixels"] = [
                    [int(k % 320), int(k // 320)] for k in (p[index], q[index])
                ]
                run["slotAndPoses"] = timeline[run["start"], [0, i + 1, j + 1]].tolist()
            row["worst"]["camera"] = int(samples[row["worst"]["camera"]])
            e = row["worst"]["edge"]
            row["worst"]["pixels"] = [
                [int(k % 320), int(k // 320)] for k in (p[e], q[e])
            ]
        results.append(row)
    if not args.individual and sum(r["pairs"] for r in results) != expected * 1024:
        raise AssertionError("missing boundary or light")
    if args.witness:
        require(args.individual, "witness requires --individual")
        with args.witness.open("x") as output:
            json.dump(
                {
                    "pack": info["packSHA256"],
                    "driver": digest(args.module.read_bytes()),
                    "capture": info["captureSHA256"],
                    "interfaces": results,
                },
                output,
                indent=2,
            )
    print(json.dumps(results))
    if args.strict and any(
        r["edgesAbove" if args.individual else "above"] for r in results
    ):
        raise SystemExit("daylight boundary exceeds reference")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--player", required=True)
    parser.add_argument("--witness", type=Path)
    parser.add_argument("--individual", action="store_true")
    parser.add_argument("--dwell", action="store_true")
    parser.add_argument("--strict", action="store_true")
    parser.add_argument("--limit", choices=("played", "first"), default="played")
    parser.add_argument(
        "--module", type=Path, default=ROOT / "studio/current/current.wasm"
    )
    main(parser.parse_args())
