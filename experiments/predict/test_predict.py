import unittest
from unittest.mock import patch

import torch

from predict import HORIZONS, Predictor, evaluate, require_better, simulate


class MotionTest(unittest.TestCase):
    def test_compact_graph_budget(self):
        model = Predictor(True, width=6)
        self.assertEqual(sum(p.numel() for p in model.parameters()), 74)
        points = torch.zeros(3, 7, 2)
        self.assertEqual(model(points, points).shape, points.shape)
        self.assertTrue(model(points, points).isfinite().all())

    def test_compact_gate_rejects_bad_holdout_scores(self):
        with self.assertRaisesRegex(AssertionError, "compact graph must beat"):
            require_better(torch.tensor([0.03, 0.27, 2.0]),
                           torch.tensor([0.04, 0.26, 2.5]),
                           "compact graph must beat the linear graph on held-out cohorts")

    def test_constant_speed(self):
        path = torch.arange(max(HORIZONS) + 2).float()
        frames = path.view(1, -1, 1, 1).expand(1, -1, 7, 2)
        self.assertEqual(evaluate(lambda a, b: 2 * b - a, frames),
                         [(0., 0.)] * len(HORIZONS))
        for t, (distance, mae) in zip(HORIZONS, evaluate(lambda a, b: b, frames)):
            self.assertAlmostEqual(distance, t * 2 ** 0.5, places=4)
            self.assertGreater(mae, 0.)

    def test_nonfinite(self):
        with patch("torch.randn", return_value=torch.full((1, 7, 2), torch.nan)):
            with self.assertRaisesRegex(ValueError, "nonfinite trajectory"):
                simulate(1, 1)
        with self.assertRaisesRegex(ValueError, "nonfinite prediction"):
            evaluate(lambda a, b: b * torch.nan, simulate(1, 1))

    def test_neighbor_ablation(self):
        # Moving a parent must have no effect on a stationary child without edges.
        torch.manual_seed(42)
        still = torch.zeros(1, 7, 2)
        moved = still.clone()
        moved[:, 1] = 1.
        for linked in (False, True):
            model = Predictor(linked)
            change = model(still, moved) - model(still, still)
            self.assertEqual(change[0, 2].abs().sum().item() > 0, linked)
            self.assertEqual(change[0, 3].abs().sum().item(), 0.)
