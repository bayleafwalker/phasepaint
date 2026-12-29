"""Bright moving patch controls for the optional crest fit."""

import unittest

import numpy as np

from falls import compile_shot
from falls_crest import carry, highlights
from falls_follow import Follow


class Crest(unittest.TestCase):
    def setUp(self):
        image = np.random.default_rng(42).integers(0, 256, (11, 13, 3), np.uint8)
        image[5, 4] = 220
        image[5, 6] = 80
        self.clip = np.stack([image, np.roll(image, 2, axis=1)])
        self.cells = np.array([5 * 13 + 4])
        self.route = np.arange(2)
        self.active = np.ones(image.shape[:2], bool)
        self.follow = Follow(35, None, self.active.shape, {})
        self.args = (self.clip, self.route, self.cells, self.active)
        self.labels = np.zeros(self.clip.shape[:3], np.uint8)
        self.labels[0, 5, 4] = 1
        self.labels[1, 5, 6] = 2
        self.layer = np.array([[230] * 3, [215] * 3, [225] * 3], np.uint8), self.labels

    def test_move(self):
        result = carry(*self.args, self.clip[0], self.layer, self.follow, set())
        self.assertEqual(result["changed"], 1)
        self.assertLess(result["after"], result["before"])
        self.assertEqual(self.labels[1, 5, 6], 3)
        self.assertEqual(self.labels[0, 5, 4], 1)

    def test_side_regression(self):
        # A closer match to the origin can still outline the moving crest.
        base = np.maximum(self.clip[1], 10) - 10
        base[5, 6] = 80
        result = carry(*self.args, base, self.layer, self.follow, set())
        self.assertEqual(result["edgeRestored"], 1)
        self.assertEqual(result["changed"], 0)

    def test_lock(self):
        self.labels[0, 5, 6] = 2
        result = carry(*self.args, self.clip[0], self.layer, self.follow, set())
        self.assertEqual(result["restored"], 1)
        self.assertEqual(result["changed"], 0)

    def test_constraints(self):
        def forward(fixed=frozenset()):
            return [
                x
                for t, _, _, d in highlights(*self.args, fixed, self.follow.mask)
                for x in d[t == 0]
            ]

        self.assertEqual(forward(), [71])
        self.assertFalse(forward({71}))
        self.follow.mask[5, 6] = 0
        self.assertFalse(forward())
        self.follow.mask[5, 6] = 255
        self.active[5, 6] = False
        self.assertFalse(forward())
        self.active[5, 6] = True
        self.clip[0, 5, 6] = 220
        self.assertFalse(forward())

    def test_flag_requires_contact_fit(self):
        with self.assertRaisesRegex(ValueError, "--follow-detail"):
            compile_shot(None, None, None, crest_paths=True)


if __name__ == "__main__":
    unittest.main()
