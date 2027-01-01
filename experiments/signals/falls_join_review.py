"""Replay River Hours on three schedules and inspect a repaired and a surviving join."""

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "assurance/river"))
from daylight import digest, validate_ownership
from outline import groups, lattice
from path_profile import physical

from check_anchors import isolate
from falls_dwell_check import camera, native


def review(source, folders, output, player, reference, limit="played"):
    if len(folders) < 2:
        raise ValueError("supply at least two editions")
    reports = [json.loads((f / "report.json").read_text()) for f in folders]
    other = [(json.loads((f / "report.json").read_text()), f) for f in reference]
    limits, borders, regions, clip = camera(
        source,
        folders[0],
        reports[0],
        [*zip(reports[1:], folders[1:], strict=True), *other],
        limit,
    )
    p, q = (np.concatenate([row[k] for row in borders]) for k in (2, 3))
    links, _ = lattice(p, q, 320)
    local = []
    motion = {}
    held = np.asarray(Image.open(folders[0] / "hold.png")) > 0
    for folder, info in zip(folders, reports, strict=True):
        if any(
            info[k] != reports[0][k]
            for k in ("passages", "maps", "periods", "contactPaths", "captureSHA256")
        ):
            raise ValueError("different clocks or footage")
        pack = (folder / "demo.qfp.gz").read_bytes()
        if digest(pack) != info["packSHA256"]:
            raise ValueError("pack changed")
        target = physical(info, folder, regions)
        validate_ownership(pack, info["periods"], target)
        _, raw = isolate(player, folder, target, info["periods"])
        if folder == folders[0]:
            control = raw
        else:
            guard = info["trials"][info["selected"]]["joinGuard"]
            mode = next(
                (m for m in ("retime", "relight", "feather") if m in guard), None
            )
            activity = []
            points = changed = 0
            before, after = [], []
            if ((control != raw).any(3) & held).any():
                raise ValueError("held site changed")
            for i, n in enumerate(info["periods"]):
                mask = target == i
                a, b = control[:n, mask], raw[:n, mask]
                ids = np.flatnonzero((a != b).any((0, 2)))
                points += len(ids)
                changed += int((a != b).any(2).sum())
                route = np.concatenate(
                    [
                        np.arange(start, end)
                        for start, end in info["passages"][i]["spans"]
                    ]
                )
                camera_rgb = clip[:, mask][:, ids][route].astype(float)
                before.append((a[:, ids] - camera_rgb).ravel())
                after.append((b[:, ids] - camera_rgb).ravel())
                for x in ids:
                    if mode:
                        old, new = (v[:, x].astype(float) for v in (a, b))
                        if mode == "retime" and sorted(map(tuple, old)) != sorted(
                            map(tuple, new)
                        ):
                            raise ValueError("retimed palette histogram changed")
                        u, v = (z - np.roll(z, 1, axis=0) for z in (old, new))
                        ratio = np.linalg.norm(v) / np.linalg.norm(u)
                        agreement = (
                            np.sum(u * v) / np.linalg.norm(u) / np.linalg.norm(v)
                        )
                        events = int(np.any(v, 1).sum() - np.any(u, 1).sum())
                        if not (
                            0.96 <= ratio <= 1.05 and agreement >= 0.88 and events >= 0
                        ):
                            raise ValueError("motion lost")
                        activity.append((ratio, agreement, events))
                    if mode not in ("relight", "feather") and not set(
                        map(tuple, b[:, x])
                    ).issubset(set(map(tuple, a[:, x]))):
                        raise ValueError("new ink outside pixel support")
            if not points:
                raise ValueError("no edits to review")
            if activity:
                motion[folder.name] = np.min(activity, axis=0).tolist()
            local.append(
                [
                    folder.name,
                    points,
                    changed,
                    *[
                        float(np.sqrt(np.square(np.concatenate(e)).mean()))
                        for e in (before, after)
                    ],
                ]
            )
    rows = []
    samples = []
    for seed, variation in [(71, 100), (401, 100), (71, 0)]:
        for folder in folders:
            excess = np.zeros((1440, len(p)))

            def observe(t, rgb, diff, excess=excess):
                excess[t] = diff

            native(player, folder, limits, borders, seed, variation, observe=observe)
            severe = excess > 5
            paired = groups(severe, links)[0] >= 2
            rows.append(
                [
                    folder.name,
                    seed,
                    variation,
                    int((excess > 0).sum()),
                    int(severe.sum()),
                    int(paired.sum()),
                    int(paired.any(1).sum()),
                ]
            )
            if (seed, variation) == (71, 100):
                samples.append((excess, paired))
    old, now = samples[0], samples[-1]
    witnesses = {}
    for name, mask in [
        ("improved", old[1] & ~now[1]),
        ("remaining", now[1]),
        ("new", now[1] & ~old[1]),
    ]:
        if not mask.any():
            continue
        scores = old[0] - now[0] if name == "improved" else now[0]
        t, k = np.unravel_index(np.where(mask, scores, -np.inf).argmax(), mask.shape)
        y, x = divmod(int(p[k]), 320)
        witnesses[name] = [
            int(t),
            x,
            y,
            round(float(old[0][t, k]), 3),
            round(float(now[0][t, k]), 3),
        ]
    if motion:
        k = np.flatnonzero((p == 139 * 320 + 151) & (q == 138 * 320 + 151))
        if len(k):
            witnesses["shadow"] = [
                1375,
                151,
                139,
                *[float(e[1375, k[0]]) for e, _ in samples],
            ]
    frames = {}

    def capture(t, rgb, diff):
        for key, (a, x, y, *_) in witnesses.items():
            if abs(a - t) <= 1:
                x, y = np.clip(x, 10, 310), np.clip(y, 8, 172)
                frames[key].append(
                    rgb.reshape(180, 320, 3)[y - 8 : y + 8, x - 10 : x + 10].copy()
                )

    for name in witnesses:
        frames[name] = []
    for folder in folders:
        native(player, folder, limits, borders, 71, 100, observe=capture)
    output.mkdir()
    for key, panels in frames.items():
        frame = np.vstack(
            [np.hstack(group) for group in np.split(np.array(panels), len(folders))]
        )
        image = Image.fromarray(frame)
        image.resize(
            (image.width * 12, image.height * 12), Image.Resampling.NEAREST
        ).save(output / f"{key}.png")
    print(
        json.dumps(
            {
                "samples": rows,
                "witnesses": witnesses,
                "local": local,
                "motionMinima": motion,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("folders", nargs="+", type=Path)
    parser.add_argument("--reference", type=Path, action="append", default=[])
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--limit", choices=("played", "first"), default="played")
    review(**vars(parser.parse_args()))
