"""Small exhaustive geometry oracles and a forced real native replay mismatch."""

import argparse
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import outline
from daylight import grade, schedule
from motion import shared


class Outline(unittest.TestCase):
    def test_bad_geometry(self):
        for p, q in [([], []), ([0], [2]), ([2], [3]), ([-1], [0]), ([0, 1], [1, 0])]:
            with self.assertRaises(ValueError):
                outline.lattice(p, q, 3)

    def test_corner_and_branch(self):
        # Four arms meet at the centre, one more arm turns right and
        # a detached segment shares a row but not a corner.
        links, ends = outline.lattice([0, 5, 0, 1, 6, 3], [1, 6, 5, 6, 11, 4], 5)
        expected = [
            {0, 1, 2, 3},
            {0, 1, 2, 3, 4},
            {0, 1, 2, 3},
            {0, 1, 2, 3},
            {1, 4},
            {5},
        ]
        self.assertEqual(list(map(set, links)), expected)
        scores = outline.summarize(np.ones((3, 6), bool), links, ends)
        self.assertEqual(scores["widest"]["segments"], 5)
        self.assertEqual(scores["joinedTicks"], 15)

    def test_line(self):
        links, ends = outline.lattice([0, 2, 4, 6], [1, 3, 5, 7], 2)

        def run(rows):
            return outline.summarize(np.array(rows, bool), links, ends)

        travel = run([[1, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 1]])
        self.assertEqual(travel["joinedTrack"]["ticks"], 3)
        self.assertEqual(travel["joinedTicks"], 6)
        gap = run([[1, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0], [0, 0, 1, 0]])
        self.assertEqual(gap["track"]["ticks"], 1)
        self.assertIsNone(gap["joinedTrack"])
        self.assertIsNone(run([[0, 0, 0, 0]])["widest"])

    def test_all_three_frames(self):
        links, ends = outline.lattice([0, 2, 4], [1, 3, 5], 2)
        for word in range(512):
            mask = ((word >> np.arange(9)) & 1).astype(bool).reshape(3, 3)
            scores = outline.summarize(mask, links, ends)
            for paired, metric in [(False, "track"), (True, "joinedTrack")]:
                # Enumerate every path, allowing a fresh start each tick.
                paths = []
                longest = 0
                for row in mask:
                    following = []
                    for x in np.flatnonzero(row):
                        if paired and not any(
                            row[y] and abs(y - x) == 1 for y in range(3)
                        ):
                            continue
                        following.append([x])
                        following.extend(
                            [*path, x] for path in paths if abs(x - path[-1]) <= 1
                        )
                    paths = following
                    longest = max([longest, *map(len, paths)])
                self.assertEqual((scores[metric] or {}).get("ticks", 0), longest)

    def test_motion(self):
        rng = np.random.default_rng(3)
        light = rng.integers(0, 256, (200, 1, 1)).repeat(3, 2)
        other = rng.integers(0, 256, (200, 1, 1)).repeat(3, 2)
        still = np.full((200, 1, 3), 80)
        # Together, mirrored, unrelated, and one side still.
        left = np.concatenate([light, light, light, light], axis=1)
        right = np.concatenate([light // 2, 255 - light, other, still], axis=1)
        for i, expected in enumerate([1, -1, 0, None]):
            got = shared(left[:, [i]], right[:, [i]])
            if expected is None:
                self.assertEqual(got, {"sides": 0, "weighted": None, "median": None})
            else:
                self.assertAlmostEqual(got["weighted"], expected, delta=0.2)
        # Three sides move together by little, one moves apart by a lot.
        left = np.concatenate([light // 8] * 3 + [light], axis=1)
        right = np.concatenate([light // 8] * 3 + [255 - light], axis=1)
        got = shared(left, right)
        self.assertGreater(got["median"], 0.9)
        self.assertLess(got["weighted"], 0)
        for bad in (left[:2], left[:, :2], left[:, :, 0]):
            with self.assertRaises(ValueError):
                shared(bad, right)

    def test_recording(self):
        # A wave crosses two neighbouring pixels. It is faint in the first
        # passage and strong in the second.
        wave = np.array([0, 2, 4, 2, 0, 60, 120, 60])
        clip = np.stack([wave, np.r_[0, wave[:-1]]], axis=1)[:, None, :, None]
        clip = clip.repeat(3, 3).astype(np.uint8)
        info = {
            "width": 2,
            "startSample": 0,
            "primary": [4],
            "passages": [{"spans": [[0, 4], [4, 8]]}],
        }
        module = outline.ROOT / "studio/current/current.wasm"
        borders = [(0, 1, np.array([0]), np.array([1]))]

        def score(samples):
            table, ids = grade(clip[:samples].reshape(samples, 2, 3), module)
            x, y = table[:, ids.reshape(samples, 2)].astype(int).transpose(2, 0, 1, 3)
            limits = np.sqrt(np.square(x - y).sum(2).max(1) / 3)[:, None]
            timeline = schedule([8], module)
            return outline.recording(clip, info, timeline, borders, limits, module)[0]

        fair = score(8)
        self.assertEqual(fair["together"]["above"], 0)
        self.assertGreater(fair["late"]["severe"], 0)
        self.assertGreater(score(4)["together"]["severe"], 0)

    def test_wrong_channel(self):
        with self.assertRaisesRegex(ValueError, "edge pixel"):
            outline.compare_frame(np.array([[0, 20, 45]]), np.array([[0, 20, 44]]))


def challenge(args):
    verify = outline.compare_frame

    def corrupt(frame, ref):
        damaged = frame.copy()
        damaged[0, 2] ^= 1
        verify(damaged, ref)

    with (
        patch.object(outline, "compare_frame", corrupt),
        unittest.TestCase().assertRaisesRegex(ValueError, "edge pixel"),
    ):
        outline.measure(args.source, [args.folder], args.player)
    print("One changed blue channel rejected in native replay.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--folder", type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    args = parser.parse_args()
    if bool(args.source) != bool(args.folder):
        parser.error("use --source and --folder together")
    if args.source:
        challenge(args)
    unittest.main(argv=["check_outline"])
