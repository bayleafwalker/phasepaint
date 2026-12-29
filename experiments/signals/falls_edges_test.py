"""Cross-check edge choices with a direct oracle and optional native playback."""

import argparse
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

import numpy as np
from falls import compile_shot, render
from falls_edges import balance_individual, forest, grades
from falls_maps import SWATCHES
from reel import check


def movement(before, after):
    a = before.astype(float) - np.roll(before, 1, axis=0)
    b = after.astype(float) - np.roll(after, 1, axis=0)
    ea = np.square(a).sum((0, 2))
    eb = np.square(b).sum((0, 2))
    moving = ea > 0
    check(np.array_equal(moving, eb > 0), "moving support changed")
    check(np.all((ea * 0.55**2 <= eb) & (eb <= ea * 1.2**2)), "movement energy")
    check(np.all((a * b).sum((0, 2)) >= 0.55 * np.sqrt(ea * eb)), "direction")
    changed = lambda x: (x != 0).any(2).sum(0)
    check(np.all(changed(b) >= 0.8 * changed(a)), "timing")
    return int(moving.sum())


class TestSolver(unittest.TestCase):
    def test_isolated(self):
        # The two sides of the border had bright and dark extremes at
        # different poses. The inner inks keep their original rhythm.
        base = np.full((1, 2, 3), 120, np.uint8)
        colors = np.repeat(np.array([[50], [80], [160], [190]], np.uint8), 3, axis=1)
        owner = np.array([[0, 1]])
        layers = []
        for i in range(2):
            seq = np.zeros((4, 1, 2), np.uint8)
            seq[:, 0, i] = [1, 4, 1, 4]
            layers.append((colors, seq))
        camera = np.array([[[[80] * 3, [165] * 3]], [[[165] * 3, [80] * 3]]], np.uint8)

        def output():
            return np.stack([render(base, layers, t)[0] for t in range(4)])

        def score(out):
            table, ids = grades(np.concatenate([camera[:, 0], out]).reshape(-1, 3))
            a = table[ids].astype(np.int32).reshape(6, 2, 1024, 3)
            cap = np.square(a[:2, 0] - a[:2, 1]).mean(-1).max(0)
            peak = np.square(a[2:, None, 0] - a[None, 2:, 1]).mean(-1).max((0, 1))
            return float((np.sqrt(peak) - np.sqrt(cap)).max())

        before = output()
        report = balance_individual(camera, owner, base, layers)
        after = output()
        self.assertAlmostEqual(report["peakBefore"], score(before))
        self.assertAlmostEqual(report["peakAfter"], max(0, score(after)))
        self.assertLess(score(after), score(before))
        self.assertEqual(movement(before, after), 2)
        with self.assertRaisesRegex(ValueError, "moving support"):
            movement(before, np.zeros_like(after))
        frozen = np.ones((1, 2), bool)
        balance_individual(camera, owner, base, layers, frozen)
        self.assertTrue(np.array_equal(after, output()))

    def test_cycle(self):
        graph = {0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2]}
        order, parent, locks = forest(graph)
        self.assertEqual(set(order), set(graph))
        self.assertEqual(len(locks), 2)
        for v, neighbours in graph.items():
            for w in neighbours:
                if parent[v] != w and parent[w] != v:
                    self.assertTrue({v, w} <= locks)

    def test_requires_balance(self):
        with self.assertRaisesRegex(ValueError, "requires multiple"):
            compile_shot(
                None,
                Path(__file__).with_suffix(".not-created"),
                None,
                individual_edges=True,
            )


def compare(paths, player):
    from PIL import Image

    a, _b = paths
    reports = [json.loads((d / "report.json").read_text()) for d in paths]
    check(reports[0]["maps"] == reports[1]["maps"], "maps changed")
    check(reports[0]["periods"] == reports[1]["periods"], "periods changed")
    check(
        reports[0].get("sharedPaths") == reports[1].get("sharedPaths"),
        "path assignment changed",
    )
    periods = reports[0]["periods"]
    clocks = (
        reports[0]
        .get("sharedPaths", {})
        .get("regionClocks", list(range(1, len(periods) + 1)))
    )
    check(
        reports[0].get("contactPaths") == reports[1].get("contactPaths"),
        "contact strips changed",
    )
    name = "clock-owners.png" if "contactPaths" in reports[0] else "owners.png"
    owners = np.asarray(Image.open(a / name).convert("RGB")).reshape(-1, 3)
    count = max(periods)

    def render_frames(folder):
        raw = subprocess.check_output(
            [player, "--crop-stream", "demo", str(count)],
            env=dict(os.environ, PP_PACK_DIR=str(folder.resolve()), PP_EVENT_LOG=""),
        )
        return np.frombuffer(raw, np.uint8).reshape(count, len(owners), 4)[:, :, :3]

    x, y = map(render_frames, paths)
    moving = 0
    for i, clock in enumerate(clocks):
        n = periods[clock - 1]
        mask = (owners == SWATCHES[i]).all(1)
        moving += movement(x[:n, mask], y[:n, mask])
    print(f"{moving} varying pixels retained. Every per-pixel motion guard passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", nargs=2, type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    args = parser.parse_args()
    unittest.main(
        argv=["falls_edges_test"], exit=False
    ).result.wasSuccessful() or sys.exit(1)
    if args.compare:
        compare(args.compare, args.player)
