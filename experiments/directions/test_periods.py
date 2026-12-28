import unittest
from periods import CANDIDATE, PRIMES, SHIPPED, first_realign, search_within_three_percent, stats

class PeriodTests(unittest.TestCase):
    def test_exact_metrics_and_boundary_realignment(self):
        self.assertEqual(first_realign((4,), 10), 4)
        self.assertEqual(first_realign((4, 6), 30), 12)
        self.assertIsNone(first_realign((4, 6), 5))
        self.assertEqual(first_realign((4, 6), 30, min_lag=20), 24)
        self.assertEqual(stats((3,), horizon=12)['seen_in_hour'], 0.1875)

    def test_requested_period_sets_and_search_bounds(self):
        for periods in (SHIPPED, CANDIDATE, PRIMES):
            result = stats(periods, horizon=720, search_horizon=100_000)
            self.assertEqual(result['periods'], list(periods))
            self.assertGreater(result['exact_repeat_ticks'], 0)
            self.assertGreaterEqual(result['seen_in_hour'], 0)
            self.assertLessEqual(result['seen_in_hour'], 1)
        self.assertGreater(first_realign(CANDIDATE, 100_000), first_realign(SHIPPED, 100_000))
        self.assertGreater(first_realign(CANDIDATE, 100_000), first_realign(PRIMES, 100_000))
        result = search_within_three_percent(horizon=100_000)
        self.assertEqual(result['periods'], list(CANDIDATE))
        self.assertEqual(result['ticks'], first_realign(CANDIDATE, 100_000))
        self.assertEqual(len(result['periods']), 3)
        for p, d in zip(result['periods'], SHIPPED):
            self.assertGreaterEqual(p, int(__import__('math').ceil(d*.97)))
            self.assertLessEqual(p, int(__import__('math').floor(d*1.03)))
        self.assertGreaterEqual(result['ticks'], 1)

if __name__ == '__main__': unittest.main()
