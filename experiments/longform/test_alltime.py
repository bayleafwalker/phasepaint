"""Small exhaustive checks for the exact periodic maximum solver."""
import itertools
import math
import unittest

import numpy as np

from alltime import all_time_maximum


def brute(tables):
    period = math.lcm(*(len(x) for x in tables)) if tables else 1
    values = [sum(int(d[t % len(d)]) for d in tables) for t in range(period)]
    best = max(values, default=0)
    return best, values.index(best), period


class ExactMaximumTests(unittest.TestCase):
    def check(self, tables, limit=100):
        got = all_time_maximum(tables, limit=limit, chunk_size=3)
        expected, _, period = brute(tables)
        self.assertEqual((got.changes, got.period), (expected, period))
        self.assertEqual(got.changes, sum(int(d[got.tick % len(d)]) for d in tables))

    def test_exhaustive_small_period_vectors(self):
        # Includes coprime and shared-factor clocks, ties, zeros, and nonzero phases.
        for periods in ((2, 3), (2, 4), (3, 6), (4, 6), (2, 3, 4)):
            vectors = [tuple(itertools.product(range(2), repeat=p)) for p in periods]
            for chosen in itertools.product(*vectors):
                self.check([np.array(x, dtype=np.int64) for x in chosen])

    def test_forces_generalized_crt_partition(self):
        # Full period 30 exceeds limit; side periods 6 and 10 fit and share gcd 2.
        tables = [np.array([0, 7, 0, 0, 2, 0], dtype=np.int64),
                  np.array([4, 0, 3, 0, 0, 2, 0, 5, 0, 0], dtype=np.int64)]
        self.check(tables, limit=10)

    def test_three_shared_clock_partition(self):
        tables = [np.array([0, 5, 1, 0]), np.array([2, 0, 4, 1, 0, 3]),
                  np.array([0, 2, 0, 7, 1, 0, 4, 0])]
        self.check(tables, limit=24)

    def test_seeded_crt_partition_vectors_against_full_period(self):
        # Force the exact two-side CRT path. Periods 6 and 10 share residues;
        # period 7 makes the connected component's full period 210, while the
        # chosen partition periods (42 and 10) fit the enumeration limit.
        rng = np.random.default_rng(20261229)
        periods = (6, 10, 7)
        for case in range(64):
            tables = [rng.integers(0, 20, size=p, dtype=np.int64) for p in periods]
            got = all_time_maximum(tables, limit=42, chunk_size=5 + case % 7)
            values = [sum(int(d[t % len(d)]) for d in tables)
                      for t in range(math.lcm(*periods))]
            self.assertEqual(got.period, 210)
            self.assertEqual(got.changes, max(values))
            self.assertEqual(got.changes,
                             sum(int(d[got.tick % len(d)]) for d in tables))

    def test_coprime_components_combine_by_crt(self):
        tables = [np.array([0, 5, 1]), np.array([2, 0, 4, 1, 0])]
        self.check(tables, limit=5)

    def test_large_pack_bounded_split_matches_exhaustive_period(self):
        # Exercise the deterministic >20-clock partition path, not just the
        # exhaustive small-component partition search. The joint period is 30,
        # while each exact side fits the ten-tick enumeration budget.
        rng = np.random.default_rng(20261230)
        periods = [6 if i % 2 == 0 else 10 for i in range(21)]
        tables = [rng.integers(0, 9, size=p, dtype=np.int64) for p in periods]
        got = all_time_maximum(tables, limit=10, chunk_size=3)
        values = [sum(int(d[t % len(d)]) for d in tables) for t in range(30)]
        self.assertEqual((got.changes, got.period), (max(values), 30))
        self.assertEqual(got.changes, values[got.tick])

    def test_large_pack_rejects_when_greedy_sides_cannot_fit(self):
        # The bounded heuristic must fail closed instead of returning a partial
        # score when no valid two-side split is within the budget.
        tables = [np.ones(p, dtype=np.int64) for p in [6, 10, 14] * 7]
        with self.assertRaisesRegex(ValueError, "no bounded two-side exact split found"):
            all_time_maximum(tables, limit=20)

    def test_rejects_unbounded_unsplittable_component(self):
        with self.assertRaisesRegex(ValueError, "no bounded two-side exact split found"):
            all_time_maximum([np.ones(6, dtype=int), np.ones(10, dtype=int),
                              np.ones(14, dtype=int)], limit=20)


if __name__ == "__main__":
    unittest.main()
