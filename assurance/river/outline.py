"""Measure and replay connected excess contrast along rendered ownership cuts."""

import argparse
import json
import os
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np
from daylight import ROOT, digest, grade, require, schedule, validate_ownership
from falls_dwell_check import camera, native
from falls_edges_test import movement
from path_profile import physical


def lattice(p, q, width):
    """Unit lines along pixel sides. Two sides meet if they share a corner."""
    require(width > 1 and len(p) == len(q) > 0, "invalid geometry")
    endpoints = []
    at = defaultdict(list)
    unique = set()
    for i, (a, b) in enumerate(zip(p, q, strict=True)):
        a, b = sorted([int(a), int(b)])
        y, x = divmod(a, width)
        require(
            a >= 0 and ((b - a == 1 and x + 1 < width) or b - a == width),
            "not pixel neighbors",
        )
        require((a, b) not in unique, "duplicate edge")
        unique.add((a, b))
        ends = (
            ((x + 1, y), (x + 1, y + 1)) if b - a == 1 else ((x, y + 1), (x + 1, y + 1))
        )
        endpoints.append(ends)
        for corner in ends:
            at[corner].append(i)
    links = np.empty((len(p), 7), np.int32)
    for i, (u, v) in enumerate(endpoints):
        adjacent = sorted((set(at[u]) | set(at[v])) - {i})
        links[i] = i
        links[i, 1 : 1 + len(adjacent)] = adjacent
    return links, endpoints


def groups(on, links):
    """Find connected outlines per frame, retaining branches at junctions."""
    counts = np.zeros_like(on, dtype=np.int32)
    largest = None
    for tick, row in enumerate(on):
        unseen = set(np.flatnonzero(row).tolist())
        while unseen:
            component = [unseen.pop()]
            for i in component:
                for j in links[i]:
                    if j in unseen:
                        unseen.remove(j)
                        component.append(int(j))
            counts[tick, component] = len(component)
            if not largest or len(component) > len(largest[1]):
                largest = tick, component
    return counts, largest


def track(mask, links, ends):
    # At most one neighbouring segment per sample. No instantaneous
    # jump across an otherwise connected component, no frame skipping.
    length = np.zeros(len(ends), np.int32)
    history = np.empty(mask.shape, np.int32)
    best = 0
    for t, on in enumerate(mask):
        pred = np.take_along_axis(
            links, length[links].argmax(1)[:, None], axis=1
        ).ravel()
        history[t] = pred
        length = (length[pred] + 1) * on
        i = int(length.argmax())
        if length[i] > best:
            best, finish, index = int(length[i]), t, i
    if not best:
        return None
    path = []
    for t in range(finish, finish - best, -1):
        path.append(index)
        index = int(history[t, index])
    return {
        "start": finish - best + 1,
        "ticks": best,
        "distinct": len(set(path)),
        "first": ends[path[-1]],
        "last": ends[path[0]],
    }


def summarize(on, links, ends):
    require(
        on.ndim == 2 and on.dtype == bool and on.shape[1] == len(ends) and len(on) > 0,
        "bad sample matrix",
    )
    counts, largest = groups(on, links)
    paired = counts >= 2
    widest = None
    if largest:
        tick, component = largest
        widest = {
            "tick": tick,
            "segments": len(component),
            "sides": [ends[i] for i in sorted(component)],
        }
    return {
        "edgeTicks": int(on.sum()),
        "joinedTicks": int(paired.sum()),
        "joinedFrames": int(paired.any(1).sum()),
        "widest": widest,
        "track": track(on, links, ends),
        "joinedTrack": track(paired, links, ends),
    }


def compare_frame(rendered, reference):
    require(
        np.array_equal(rendered, reference),
        "native edge pixel disagrees with phase replay",
    )


def measure(source, folders, player):
    reports = [json.loads((f / "report.json").read_text()) for f in folders]
    info = reports[0]
    periods = info["periods"]
    require(
        [info["width"], info["height"], info["hz"], info["startMs"]]
        == [320, 180, 12, 0]
        and 1 <= len(periods) <= 5
        and all(type(n) is int and 1 <= n <= 384 for n in periods)
        and 1 <= info["braidSamples"] <= 384,
        "unexpected profile",
    )
    limits, borders, regions = camera(
        source, folders[0], info, zip(reports[1:], folders[1:], strict=True)
    )
    p, q = (np.concatenate([row[index] for row in borders]) for index in (2, 3))
    links, ends = lattice(p, q, 320)
    original = regions.ravel()[p] != regions.ravel()[q]
    module = ROOT / "studio/current/current.wasm"
    pixels = np.unique(np.r_[p, q])
    answer = {
        "capture": info["captureSHA256"],
        "edges": len(p),
        "boundaryPixels": len(pixels),
        "periods": periods,
        "editions": [],
    }
    before = prior_target = prior = None
    for folder, row in zip(folders, reports, strict=True):
        for key in [
            "width",
            "height",
            "hz",
            "startMs",
            "primary",
            "captureSHA256",
            "startSample",
            "maps",
            "sha256",
            "braidSamples",
        ]:
            require(info.get(key) == row.get(key), "not the same shot or ownership")
        blob = (folder / "demo.qfp.gz").read_bytes()
        require(digest(blob) == row["packSHA256"], "pack mismatch")
        periods = row["periods"]
        target = physical(row, folder, regions)
        validate_ownership(blob, periods, target)
        clocks = target.ravel()[pixels] + 1
        timeline = schedule(periods, module)
        raw = subprocess.check_output(
            [player, "--crop-stream", "demo", str(max(periods))],
            env=dict(os.environ, PP_PACK_DIR=str(folder.resolve()), PP_EVENT_LOG=""),
        )
        crop = np.frombuffer(raw, np.uint8).reshape(max(periods), 180 * 320, 4)[
            :, :, :3
        ]
        table, ids = grade(crop[:, pixels], module)
        ids = ids.reshape(max(periods), len(pixels))
        excess = np.empty((len(timeline), len(p)))

        def observe(
            t,
            rgb,
            diff,
            clocks=clocks,
            timeline=timeline,
            ids=ids,
            table=table,
            excess=excess,
        ):
            slot = timeline[t, 0]
            key = ids[timeline[t, clocks], np.arange(len(pixels))]
            compare_frame(rgb[pixels], table[slot, key])
            excess[t] = diff

        fixed = native(player, folder, limits, borders, 71, 100, observe=observe)
        report = {
            "pack": digest(blob),
            "bytes": len(blob),
            "all": summarize(excess > 0, links, ends),
            "severe": summarize(excess > 5, links, ends),
        }
        require(
            report["all"]["edgeTicks"] == fixed["edgeTicks"]
            and report["severe"]["edgeTicks"] == fixed["aboveFive"]["edgeTicks"],
            "wrong count",
        )
        if not original.all():
            for label, mask in [("original", original), ("interior", ~original)]:
                report[label] = {
                    "edges": int(mask.sum()),
                    "above": int((excess[:, mask] > 0).sum()),
                    "severe": int((excess[:, mask] > 5).sum()),
                }
        if "sharedPaths" in row:
            report["regionClocks"] = row["sharedPaths"]["regionClocks"]
            report["periods"] = periods
        if prior is not None and not np.array_equal(target, prior_target):

            def moving(render, owners, cycles):
                change = np.zeros(render.shape[1], bool)
                for k, period in enumerate(cycles):
                    use = owners.ravel() == k
                    change[use] = (render[:period, use] != render[0, use]).any((0, 2))
                return change

            a = moving(prior, prior_target, before["periods"])
            b = moving(crop, target, periods)
            report["motionChange"] = {
                "kept": int((a & b).sum()),
                "lost": int((a & ~b).sum()),
                "gained": int((~a & b).sum()),
            }
        elif prior is not None:
            require(before["periods"] == periods, "periods changed")
            report["motionRetained"] = sum(
                movement(prior[:n, target.ravel() == i], crop[:n, target.ravel() == i])
                for i, n in enumerate(periods)
            )
        prior = crop
        before = row
        prior_target = target
        answer["editions"].append(report)
    return answer


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("folders", type=Path, nargs="+")
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    args = parser.parse_args()
    print(json.dumps(measure(args.source, args.folders, args.player), indent=2))
