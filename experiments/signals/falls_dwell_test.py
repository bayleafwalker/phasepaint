"""Small independent oracles for the duration-aware boundary solver."""

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from falls import compile_shot
from falls_dwell import charges, dwell_cost, schedule
from falls_edges import Cell

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "assurance/river"))
from dwell import schedule as player_schedule


def scalar(row):
    value = 0.0
    run = 0
    for level in row:
        if level <= 0:
            run = 0
            continue
        value += 1 + 0.5 * level + 0.1 * level**2 + 0.15 * run
        run += 1
    return value


class Duration(unittest.TestCase):
    def test_schedule(self):
        periods = [132, 143, 139, 138]
        np.testing.assert_array_equal(
            schedule(periods).T,
            player_schedule(periods, ROOT / "studio/current/current.wasm"),
        )

    def test_runs(self):
        values = np.array(
            [[2, 2, 2, 0, 0], [2, 0, 2, 0, 2], [0, 0, -1, -1, 0], [2, 2, 2, 2, 2]],
            float,
        )
        actual = charges(values)
        np.testing.assert_allclose(actual, [scalar(row) for row in values])
        self.assertGreater(actual[0], actual[1])

    def test_chunks(self):
        rng = np.random.default_rng(42)
        excess = rng.normal(size=(5, 3, 7))
        left = rng.integers(0, 5, (15, 4))
        right = rng.integers(0, 3, (14, 2))
        a, b, slots = [rng.integers(0, k, 101) for k in (4, 2, 7)]
        risk = np.ones((len(left), len(right)))
        risk[1, 2:4] = [-1, 2]
        scored = dwell_cost(risk, excess, left, right, a, b, slots)
        for (i, j), r in np.ndenumerate(risk):
            want = scalar(excess[left[i, a], right[j, b], slots]) if 0 < r <= 1 else 0
            self.assertAlmostEqual(scored[i, j], want)

    def test_static(self):
        ground = np.array([[0, 0, 0], [20, 20, 20], [21, 21, 21]], np.uint8)
        for fixed, enabled, label, count in [
            (True, True, 0, 1),
            (False, False, 0, 1),
            (False, True, 0, 2),
            (False, True, 1, 1),
        ]:
            cell = Cell(
                ground[0], ground[1:], np.full(5, label), fixed, ground, enabled
            )
            self.assertEqual(cell.options.shape, (count, 1))
            self.assertTrue(cell.compatible(0).all())
            if count == 2:
                np.testing.assert_array_equal(
                    cell.palette[cell.options[1, 0]], ground[1]
                )

    def test_invalid_profiles(self):
        with tempfile.TemporaryDirectory() as work:
            for hz, individual in [(12, False), (24, True)]:
                with self.assertRaisesRegex(ValueError, "--edge-dwell requires"):
                    compile_shot(
                        None,
                        Path(work) / "out",
                        None,
                        edge_dwell=True,
                        hz=hz,
                        individual_edges=individual,
                        balance_edges=True,
                    )


if __name__ == "__main__":
    unittest.main()
