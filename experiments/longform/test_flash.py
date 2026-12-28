"""Small synthetic controls for the abrupt-flash diagnostic only."""
import unittest

import itertools

import numpy as np

from flash import PAIR_LIMIT, rolling_opposing_counts


class AbruptFlashTests(unittest.TestCase):
    def test_forced_synthetic_failure_is_detected(self):
        alternating = np.array([0.45, 0.65] * 6, dtype=np.float32)[:, None]
        self.assertGreater(int(rolling_opposing_counts(alternating)[0]), PAIR_LIMIT)

    def test_small_swings_do_not_count(self):
        slow = np.array([0.40, 0.44, 0.48, 0.52, 0.56, 0.60,
                         0.56, 0.52, 0.48, 0.44, 0.40, 0.40], dtype=np.float32)[:, None]
        self.assertEqual(int(rolling_opposing_counts(slow)[0]), 0)

    def test_darker_state_cutoff_is_applied(self):
        bright = np.array([0.85, 0.98] * 6, dtype=np.float32)[:, None]
        self.assertEqual(int(rolling_opposing_counts(bright)[0]), 0)

    def test_rolling_window_matches_direct_brute_force(self):
        for seq in itertools.product((0.3, 0.9), repeat=12):
            values = np.asarray(seq, dtype=np.float32)[:, None]
            events = []
            for i in range(12):
                a, b, c = (float(values[(i+j) % 12, 0]) for j in range(3))
                d1, d2 = b-a, c-b
                events.append(int(d1*d2 < 0 and abs(d1) >= .1 and abs(d2) >= .1 and min(a,b,c) < .8))
            expected = max(sum(events[(start+j) % 12] for j in range(10)) for start in range(12))
            self.assertEqual(int(rolling_opposing_counts(values)[0]), expected)


if __name__ == "__main__":
    unittest.main()
