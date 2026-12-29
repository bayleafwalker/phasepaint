"""Small controls for the joint cut fit."""

import unittest

import numpy as np

from falls import compile_shot
from falls_join import guard, preserve, tables


class Join(unittest.TestCase):
    def setUp(self):
        self.colors = np.array([[40] * 3, [90] * 3], np.uint8)
        labels = np.tile(np.array([1, 2], np.uint8), 30)
        self.track = np.repeat(labels[:, None, None], 2, axis=2)
        self.source = self.colors[self.track - 1]
        self.track[5, 0, 0] = 1
        self.authored = np.array([[0, 1]])
        self.held = np.array([[False, True]])

    def fit(self):
        return guard(
            self.source,
            self.source,
            [np.arange(len(self.track))],
            self.authored,
            np.zeros_like(self.authored),
            self.source[0],
            [(self.colors, self.track)],
            self.held,
        )

    def test_synchronous(self):
        result = self.fit()
        self.assertEqual(result["poses"], 1)
        self.assertTrue(np.array_equal(self.track[:, 0, 0], self.track[:, 0, 1]))

    def test_held(self):
        self.held[:] = True
        self.assertEqual(self.fit()["poses"], 0)

    def test_cyclic_guard(self):
        trace = self.source[:, 0, 0].astype(float)
        self.assertTrue(preserve(trace, trace))
        self.assertFalse(preserve(trace, np.roll(trace, 1, axis=0)))
        self.assertFalse(preserve(trace, np.zeros_like(trace)))

    def test_wide_inks(self):
        palette = np.repeat(np.arange(32, dtype=np.uint8)[:, None], 3, axis=1)
        _, _, score = next(tables(self.source, [(0, 1)], {0: palette, 1: palette}))
        self.assertTrue(np.array_equal(score, score.T))
        self.assertTrue((score.diagonal() == 0).all())
        self.assertGreater(score[31, 0], 0)

    def test_flags(self):
        with self.assertRaisesRegex(ValueError, "--fit-shared"):
            compile_shot(None, None, None, join_guard=True)


if __name__ == "__main__":
    unittest.main()
