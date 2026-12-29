"""Small exhaustive geometry oracles and a forced real native replay mismatch."""

import argparse
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import outline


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
