"""Small moving-edge controls for pose swapping and light correction."""

import unittest

import numpy as np

from falls import compile_shot
from falls_bank import keeps_motion, repair


class Bank(unittest.TestCase):
    def setUp(self):
        self.colors = np.array([[45] * 3, [90] * 3, [68] * 3], np.uint8)
        row = np.tile(np.array([1, 2], np.uint8), 32)
        self.track = np.broadcast_to(row[:, None, None], (64, 2, 2)).copy()
        self.source = self.colors[self.track - 1]
        self.track[5:7, 0, :] = self.track[5:7, 0, :][::-1].copy()
        self.authored = np.array([[0, 0], [1, 1]])
        self.held = np.array([[False, True], [True, True]])

    def run_fit(self, mode):
        return repair(
            self.source,
            self.source,
            [np.arange(len(self.track))],
            self.authored,
            np.zeros_like(self.authored),
            self.source[0],
            [(self.colors, self.track)],
            self.held,
            mode,
        )

    def test_swap(self):
        original = self.track.copy()
        result = self.run_fit("retime")
        self.assertEqual(result["poses"], 2)
        np.testing.assert_array_equal(
            np.sort(self.track, axis=0), np.sort(original, axis=0)
        )
        np.testing.assert_array_equal(self.track[:, self.held], original[:, self.held])

    def test_light(self):
        for mode in ("relight", "feather"):
            with self.subTest(mode=mode):
                saved = self.track.copy()
                self.assertGreater(self.run_fit(mode)["poses"], 0)
                self.track[:] = saved

    def test_hold(self):
        self.held[:] = True
        self.assertEqual(self.run_fit("relight")["poses"], 0)

    def test_noop(self):
        self.authored[:] = 0
        self.assertEqual(self.run_fit("feather")["poses"], 0)

    def test_direction(self):
        old = self.source[:, 0, 0].astype(float)
        self.assertTrue(keeps_motion(old, old))
        self.assertFalse(keeps_motion(old, np.roll(old, 1, axis=0)))
        self.assertFalse(keeps_motion(old, np.zeros_like(old)))

    def test_flag(self):
        with self.assertRaisesRegex(ValueError, "--join-guard"):
            compile_shot(None, None, None, join_treatment="retime")


if __name__ == "__main__":
    unittest.main()
