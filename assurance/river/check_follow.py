"""Measure detail correspondence in native frames under an alternate RGB matcher."""

import argparse
import json
import os
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

import numpy as np
from daylight import digest, interfaces, ownership, read, validate_ownership
from falls import compile_shot
from falls_dwell_check import delivery
from falls_edges_test import movement
from falls_follow import Follow, brush, links
from path_profile import physical
from PIL import Image
from revision import make, restore


class Details(unittest.TestCase):
    def setUp(self):
        self.ids = np.ones((11, 13), bool)
        self.scene = np.random.default_rng(42).integers(0, 256, (11, 13, 3), np.uint8)
        self.clip = np.stack([self.scene, np.roll(self.scene, 2, axis=1)])
        self.p = np.array([5 * 13 + 4])

    def test_motion(self):
        pairs = list(links(self.clip, np.arange(2), self.p, self.ids))
        self.assertEqual(len(pairs), 2)
        for t, _, u, dest in pairs:
            self.assertEqual(int(dest[0]), self.p[0] + 2 * (u[0] - t[0]))

    def test_wrap(self):
        # The last pose can precede pose zero in the *recording*.
        route = np.array([1, 0])
        self.assertIn(
            (1, 5 * 13 + 4, 5 * 13 + 6), alternate(self.clip, route, self.p, self.ids)
        )
        raw = self.clip[route]
        self.assertEqual(
            residual(raw, self.clip, route, {(1, 5 * 13 + 4, 5 * 13 + 6)}), 0
        )

    def test_occlusion(self):
        self.ids.flat[self.p + 2] = False
        self.assertFalse(
            any(t[0] == 0 for t, *_ in links(self.clip, np.arange(2), self.p, self.ids))
        )
        self.assertFalse(list(links(self.clip[[0, 0]], np.arange(2), self.p, self.ids)))
        self.assertFalse(
            list(links(np.zeros_like(self.clip), np.arange(2), self.p, self.ids))
        )
        self.assertFalse(
            list(links(self.clip[[0, 0, 1]], np.array([0, 2]), self.p, self.ids))
        )

    def test_duplicate(self):
        self.clip[1, 4:7, 1:4] = self.clip[0, 4:7, 3:6]
        self.assertFalse(
            any(t[0] == 0 for t, *_ in links(self.clip, np.arange(2), self.p, self.ids))
        )

    def test_preview(self):
        files = {}
        follow = Follow(35, None, self.ids.shape, files)
        events = np.array([[True], [False], [False], [False]])
        follow.record(self.p, events, events)
        follow.save(files)
        for key in ["detail-coverage.png", "detail-edits.png"]:
            preview = np.asarray(Image.open(BytesIO(files[key])))
            self.assertEqual(preview.sum(), 128)
            self.assertEqual(preview.flat[self.p[0]], 128)
        with self.assertRaisesRegex(ValueError, "unmatched"):
            follow.record(self.p, ~events, events)

    def test_mask(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "mask.png"
            Image.fromarray(self.scene).save(path)
            with self.assertRaisesRegex(ValueError, "grayscale"):
                brush(path, self.ids.shape, {})
            mask = self.scene[:, :, 0]
            Image.fromarray(mask).save(path, transparency=51)
            with self.assertRaisesRegex(ValueError, "grayscale"):
                brush(path, self.ids.shape, {})
            Image.fromarray(mask).save(path)
            files = {}
            np.testing.assert_array_equal(brush(path, self.ids.shape, files), mask)
            np.testing.assert_array_equal(
                np.asarray(Image.open(BytesIO(files["detail-mask.png"]))), mask
            )
            with self.assertRaisesRegex(ValueError, "grayscale"):
                brush(path, (12, 13), {})
            with self.assertRaisesRegex(ValueError, "strength"):
                compile_shot(None, Path(work) / "out", None, follow_detail=101)
            with self.assertRaisesRegex(ValueError, "requires"):
                compile_shot(None, Path(work) / "out", None, detail_mask=path)


def alternate(capture, route, cells, eligible):
    """5x5 RGB abs error, one-way search to four pixels on consecutive frames."""
    h, w = eligible.shape
    image = capture.reshape(len(capture), -1, 3)
    patch = np.array([y * w + x for y in range(-2, 3) for x in range(-2, 3)])
    offsets = np.array([(dy, dx) for dy in range(-4, 5) for dx in range(-4, 5)])
    loc = np.column_stack(np.divmod(cells, w))
    candidates = loc[:, None] + offsets

    def inside(x):
        return ((x >= 2) & (x < [h - 2, w - 2])).all(-1)

    valid = inside(loc)[:, None] & inside(candidates)
    dest = np.where(valid, candidates[:, :, 0] * w + candidates[:, :, 1], 2 * w + 2)
    valid &= eligible.ravel()[dest]
    source = np.where(inside(loc), cells, 2 * w + 2)
    output = []
    for t in np.flatnonzero(np.roll(route, -1) - route == 1):
        a = image[route[t], source[:, None] + patch].astype(np.int16)
        b = image[route[(t + 1) % len(route)], dest[:, :, None] + patch]
        e = np.abs(a[:, None] - b).sum((2, 3))
        e[~valid] = 10**8
        j = e.argmin(1)
        best, runner = np.partition(e, 1, axis=1)[:, :2].T
        picked = dest[np.arange(len(cells)), j]
        use = (best < 25 * 3 * 26) & (best * 100 < runner * 95) & (picked != cells)
        output.extend(
            (int(t), int(x), int(y))
            for x, y in zip(cells[use], picked[use], strict=True)
        )
    return set(output)


def residual(raw, capture, route, pairs):
    if not pairs:
        return None
    t, x, y = np.array(sorted(pairs)).T
    output = raw.reshape(len(raw), -1, 3)
    source = capture.reshape(len(capture), -1, 3)
    error = (output[t, x].astype(float) - output[(t + 1) % len(route), y]) - (
        source[route[t], x].astype(float) - source[route[(t + 1) % len(route)], y]
    )
    return round(float(np.sqrt(np.square(error).mean())), 5)


def audit(args):
    from check_anchors import isolate

    folders = args.folders
    folder = folders[0]
    info = json.loads((folder / "report.json").read_text())
    clip = read(args.source, 320, info["braidSamples"], 12, 0)
    if digest(clip) != info["captureSHA256"]:
        raise ValueError("wrong recording")
    ref, regions = ownership(folder, info, clip)
    target = physical(info, folder, regions)
    clock = args.clock - 1
    periods = info["periods"]
    if clock < 0 or clock >= len(periods):
        raise ValueError("unknown clock")
    route = np.concatenate(
        [np.arange(a, b) for a, b in info["passages"][clock]["spans"]]
    )
    if len(route) != periods[clock]:
        raise ValueError("wrong route")
    eligible = target == clock
    held = np.asarray(Image.open(folder / "hold.png")) > 0
    eligible &= ~held
    cells = []
    for _, _, p, q in interfaces(ref, regions):
        use = (target.ravel()[p] == clock) & (target.ravel()[q] == clock)
        cells.extend([p[use], q[use]])
    cells = np.unique(np.concatenate(cells))
    if not len(cells):
        raise ValueError("no matching contact")
    tracked = set()
    for t, i, u, dest in links(clip, route, cells, eligible):
        for a, b, x, y in zip(t, u, cells[i], dest, strict=True):
            tracked.add(
                (int(a), int(x), int(y))
                if route[a] < route[b]
                else (int(b), int(y), int(x))
            )
    alternate_set = alternate(clip, route, cells, eligible)
    pairs = {
        "tracked": tracked,
        "rgb": alternate_set,
        "rgbOnly": alternate_set - tracked,
    }
    report = {
        "cells": len(cells),
        "pairs": {key: len(rows) for key, rows in pairs.items()},
        "editions": [],
    }
    active = np.zeros((len(route), target.size), bool)
    for t, x, y in tracked:
        active[t, x] = True
        active[(t + 1) % len(route), y] = True
    on_contact = np.zeros(target.size, bool)
    on_contact[cells] = True
    active &= on_contact
    for folder in folders:
        row = json.loads((folder / "report.json").read_text())
        if any(
            info[k] != row[k]
            for k in [
                "maps",
                "contactPaths",
                "periods",
                "captureSHA256",
                "startSample",
                "passages",
            ]
        ):
            raise ValueError("comparison must preserve contacts and paths")
        if not np.array_equal(target, physical(row, folder, regions)):
            raise ValueError("clock assignments disagree")
        blob = (folder / "demo.qfp.gz").read_bytes()
        if digest(blob) != row["packSHA256"]:
            raise ValueError("wrong pack")
        validate_ownership(blob, periods, target)
        _, raw = isolate(args.player, folder, target, periods)
        painted = raw[: len(route)].reshape(len(route), -1, 3)[:, cells]
        camera = clip.reshape(len(clip), -1, 3)[route][:, cells]
        diff = painted.astype(float) - camera
        result = {
            "pack": digest(blob),
            "delivery": delivery(blob),
            "error": {
                key: residual(raw, clip, route, rows) for key, rows in pairs.items()
            },
            "localRGB": round(float(np.sqrt(np.square(diff).mean())), 5),
            "localChange": round(
                float(np.sqrt(np.square(np.diff(diff, axis=0)).mean())), 5
            ),
        }
        if folder == folders[0]:
            reference = raw
            control = blob
        else:
            mask = folder / "detail-mask.png"
            if digest(mask.read_bytes()) != row["followDetail"]["maskSHA256"]:
                raise ValueError("wrong detail mask")
            permitted = active & (np.asarray(Image.open(mask)).ravel() > 0)
            changed = (reference != raw).any(3).reshape(len(raw), -1)
            if (changed & ~permitted[np.arange(len(raw)) % len(route)]).any():
                raise ValueError("untracked pose edited")
            for name, events in [
                ("detail-coverage.png", permitted),
                ("detail-edits.png", changed[: len(route)]),
            ]:
                expected = np.rint(255 * np.sqrt(events.mean(0))).astype(np.uint8)
                if not np.array_equal(
                    expected, np.asarray(Image.open(folder / name)).ravel()
                ):
                    raise ValueError("incorrect detail preview")
            result["changed"] = int(changed[: len(route)].sum())
            result["moving"] = sum(
                movement(reference[:n, target == i], raw[:n, target == i])
                for i, n in enumerate(periods)
            )
            patch = make(control, blob)
            if restore(control, patch, bytes.fromhex(digest(patch))) != blob:
                raise ValueError("wrong revision")
            result["patchBytes"] = len(patch)
        report["editions"].append(result)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--source", type=Path)
    parser.add_argument("--clock", type=int, default=3)
    parser.add_argument("folders", type=Path, nargs="*")
    args = parser.parse_args()
    if args.folders or args.source:
        if len(args.folders) < 2 or not args.source:
            parser.error("expected --source, control and edited folders")
        print(json.dumps(audit(args), indent=2))
    else:
        unittest.main(argv=["check_follow"])
