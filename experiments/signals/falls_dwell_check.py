"""Measure actual native frames and transfer costs for a pair of River editions."""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from falls_edges_test import movement

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "assurance/river"))
from daylight import camera_samples, digest, grade, ownership, read
from dwell import summarize
from lfd import inflate, require
from pages import compile_pages
from path_profile import physical, union_borders
from revision import make, restore


def camera(source, folder, info, others=(), limit="played"):
    """Contrast allowed at each side and light, and the recording that sets it."""
    clip = read(source, 320, info["braidSamples"], 12, 0)
    editions = [(info, folder), *others]
    require(digest(clip) == info["captureSHA256"], "wrong camera clip")
    ref, regions = ownership(folder, info, clip)
    borders = union_borders(
        ref,
        regions,
        [
            physical(row, f, regions)
            for row, f in editions
            if "contactPaths" in row
        ],
    )
    caps = []
    samples = np.unique(
        np.concatenate([camera_samples(row, clip, limit) for row, _ in editions])
    )
    frames = clip[samples].reshape(len(samples), -1, 3)
    for _, _, p, q in borders:
        table, ids = grade(
            np.concatenate([frames[:, p], frames[:, q]]),
            ROOT / "studio/current/current.wasm",
        )
        ix = ids.reshape(2, len(frames), len(p))
        cap = []
        for lookup in table:
            x, y = lookup[ix].astype(np.int32)
            cap.append(np.square(x - y).sum(2).max(0))
        caps.append(np.stack(cap))
    return np.sqrt(np.concatenate(caps, axis=1) / 3), borders, regions, clip


def delivery(blob):
    manifest, groups = compile_pages(blob, 12)
    return {
        "gzip": len(blob),
        "inflated": len(inflate(blob)),
        "first": len(manifest) + len(groups[0]),
        "all": len(manifest) + sum(map(len, groups)),
        "groups": len(groups),
    }


def native(player, folder, limits, borders, seed, strength, *, observe=None):
    """Stream full RGBAs through Blood. Keep only the measured differences."""
    times = (np.arange(1440, dtype="<u8") * 1000 + 11) // 12
    slots = times * 1024 // 120000
    args = [
        player,
        "--flow-stream",
        "demo",
        str(len(times)),
        str(seed),
        str(strength),
        "120",
    ]
    env = dict(os.environ, PP_PACK_DIR=str(folder.resolve()), PP_EVENT_LOG="")
    p, q = (np.concatenate([row[index] for row in borders]) for index in (2, 3))
    excess = np.empty((len(times), len(p)), float)
    with tempfile.TemporaryFile() as plan:
        plan.write(times.tobytes())
        plan.seek(0)
        with subprocess.Popen(
            args, stdin=plan, stdout=subprocess.PIPE, env=env
        ) as proc:
            for i, slot in enumerate(slots):
                raw = proc.stdout.read(320 * 180 * 4)
                require(len(raw) == 320 * 180 * 4, "short native playback")
                rgb = np.frombuffer(raw, np.uint8).reshape(-1, 4)[:, :3]
                diff = rgb[p].astype(np.int32) - rgb[q]
                excess[i] = np.sqrt(np.square(diff).sum(1) / 3) - limits[slot]
                if observe is not None:
                    observe(i, rgb, excess[i])
            require(
                not proc.stdout.read(1) and proc.wait() == 0, "native playback failed"
            )
    report = summarize(excess > 0)
    report.update(
        positive=float(excess.clip(min=0).sum()), aboveFive=summarize(excess > 5)
    )
    for row in [report, report["aboveFive"]]:
        if row["longest"]:
            k = row["longest"]["edge"]
            row["longest"]["pixels"] = [
                [int(v % 320), int(v // 320)] for v in (p[k], q[k])
            ]
    return report


def measure(args):
    old, new = args.folders
    reports = [json.loads((d / "report.json").read_text()) for d in (old, new)]
    for key in ["periods", "captureSHA256", "startSample", "maps"]:
        require(reports[0][key] == reports[1][key], "not the same painting")
    limits, borders, regions, _ = camera(
        args.source, old, reports[0], [(reports[1], new)], args.limit
    )
    target = physical(reports[0], old, regions)
    require(
        np.array_equal(target, physical(reports[1], new, regions)),
        "clock mapping changed",
    )
    regions = target
    payloads = []
    before_after = []
    output = {}
    for folder, info in zip(args.folders, reports, strict=True):
        blob = (folder / "demo.qfp.gz").read_bytes()
        require(digest(blob) == info["packSHA256"], "pack mismatch")
        payloads.append(blob)
        count = max(info["periods"])
        data = subprocess.check_output(
            [args.player, "--crop-stream", "demo", str(count)],
            env=dict(os.environ, PP_PACK_DIR=str(folder.resolve()), PP_EVENT_LOG=""),
        )
        before_after.append(
            np.frombuffer(data, np.uint8).reshape(count, 180, 320, 4)[:, :, :, :3]
        )
        row = {"pack": digest(blob), "delivery": delivery(blob)}
        for seed, strength in [(71, 100), (401, 100), (71, 0)]:
            row[f"{seed}/{strength}"] = native(
                args.player, folder, limits, borders, seed, strength
            )
        output[folder.name] = row
    output["moving"] = sum(
        movement(before_after[0][:n, regions == i], before_after[1][:n, regions == i])
        for i, n in enumerate(reports[0]["periods"])
    )
    patch = make(*payloads)
    require(
        restore(payloads[0], patch, bytes.fromhex(digest(patch))) == payloads[1],
        "patch failed",
    )
    output["patchBytes"] = len(patch)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("folders", type=Path, nargs=2)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--limit", choices=("played", "first"), default="played")
    print(json.dumps(measure(parser.parse_args()), indent=2))
