"""Audit the River Hours contact-to-interior edits against native playback."""

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "assurance/river"))
from check_follow import alternate, residual
from daylight import digest, interfaces, ownership, read, validate_ownership
from path_profile import physical

from check_anchors import isolate
from falls_crest import highlights
from falls_follow import links


def audit(source, baseline, tracked, player):
    info, row = [
        json.loads((folder / "report.json").read_text())
        for folder in (baseline, tracked)
    ]
    for key in (
        "captureSHA256",
        "maps",
        "contactPaths",
        "periods",
        "passages",
        "startSample",
    ):
        if info[key] != row[key]:
            raise ValueError(f"{key} differs between editions")
    detail = info.get("followDetail")
    if (
        not detail
        or detail.get("crestPaths")
        or row.get("followDetail")
        != {
            **info["followDetail"],
            "crestPaths": True,
        }
    ):
        raise ValueError("use the same strength and brush with crest paths off then on")
    clip = read(source, 320, info["braidSamples"], 12, 0)
    if digest(clip) != info["captureSHA256"]:
        raise ValueError("recording differs")
    ref, regions = ownership(baseline, info, clip)
    owners = physical(info, baseline, regions)
    clock = 2
    periods = info["periods"]
    route = np.concatenate(
        [np.arange(a, b) for a, b in info["passages"][clock]["spans"]]
    )
    if len(route) != periods[clock]:
        raise ValueError("route length differs")
    eligible = (owners == clock) & (np.asarray(Image.open(baseline / "hold.png")) == 0)
    mask = np.asarray(Image.open(baseline / "detail-mask.png"))
    cells = []
    for _, _, p, q in interfaces(ref, regions):
        both = (owners.ravel()[p] == clock) & (owners.ravel()[q] == clock)
        cells.extend([p[both], q[both]])
    cells = np.unique(np.concatenate(cells))
    fixed = set()
    for _, _, p, q in interfaces(ref, owners):
        fixed.update(np.r_[p, q].tolist())
    allowed = np.zeros((len(route), owners.size), bool)
    for _, _, u, dest in highlights(clip, route, cells, eligible, fixed, mask):
        allowed[u, dest] = True
    sites = np.flatnonzero(allowed.any(0))
    if not sites.size:
        raise ValueError("no eligible sites")
    compiler = set()
    for t, i, u, dest in links(clip, route, cells, eligible):
        for a, x, b, y in zip(t, cells[i], u, dest, strict=True):
            compiler.add((a, x, y) if route[a] < route[b] else (b, y, x))
    separate = alternate(clip, route, cells, eligible) - compiler
    # Check all adjacent sides touching the permitted sites on this clock.
    grid = np.arange(owners.size).reshape(owners.shape)
    p = np.r_[grid[:-1].ravel(), grid[:, :-1].ravel()]
    q = np.r_[grid[1:].ravel(), grid[:, 1:].ravel()]
    near = allowed.any(0)
    use = (near[p] | near[q]) & eligible.ravel()[p] & eligible.ravel()[q]
    p, q = p[use], q[use]
    camera = clip.reshape(len(clip), -1, 3)
    gradients = camera[route[:, None], p].astype(float) - camera[route[:, None], q]
    output = []
    for folder, meta in [(baseline, info), (tracked, row)]:
        blob = (folder / "demo.qfp.gz").read_bytes()
        if (
            digest(blob) != meta["packSHA256"]
            or digest((folder / "detail-mask.png").read_bytes())
            != meta["followDetail"]["maskSHA256"]
        ):
            raise ValueError("wrong pack or mask")
        if not np.array_equal(owners, physical(meta, folder, regions)):
            raise ValueError("ownership changed")
        validate_ownership(blob, periods, owners)
        _, raw = isolate(player, folder, owners, periods)
        flat = raw.reshape(len(raw), -1, 3)
        if folder == baseline:
            control = flat
        else:
            changed = (flat != control).any(2)
            if (changed & ~allowed[np.arange(len(raw)) % len(route)]).any():
                raise ValueError("unmatched or pinned pixel changed")
            changed = changed[: len(route)]
            for name, events in [("coverage", allowed), ("edits", changed)]:
                image = np.asarray(Image.open(folder / f"detail-{name}.png"))
                if not np.array_equal(
                    image.ravel()[sites],
                    np.rint(255 * np.sqrt(events[:, sites].mean(0))),
                ):
                    raise ValueError("incorrect preview")
        error = (
            flat[: len(route), sites].astype(float)
            - clip.reshape(len(clip), -1, 3)[route][:, sites]
        )
        diff = flat[: len(route), p].astype(float) - flat[: len(route), q] - gradients
        output.append(
            {
                "bytes": len(blob),
                "sha256": digest(blob),
                "compiler": residual(raw, clip, route, compiler),
                "separate": residual(raw, clip, route, separate),
                "spatialChange": float(np.sqrt(np.square(diff).mean())),
                "localRGB": float(np.sqrt(np.square(error).mean())),
                "cyclicChange": float(
                    np.sqrt(np.square(error - np.roll(error, 1, axis=0)).mean())
                ),
            }
        )
    if output[1]["spatialChange"] > output[0]["spatialChange"]:
        raise ValueError("crest fit increased side error")
    return {
        "compilerPairs": len(compiler),
        "separatePairs": len(separate),
        "sites": len(sites),
        "sides": len(p),
        "guided": int(allowed.sum()),
        "changed": int(changed.sum()),
        "editions": output,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "baseline", "tracked"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    print(json.dumps(audit(**vars(parser.parse_args())), indent=2))
