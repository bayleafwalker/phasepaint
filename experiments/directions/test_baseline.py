"""Reproducible, tiny controls for the palette-cycling baseline."""
import sys
from pathlib import Path
import unittest
import numpy as np

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from baseline import controls, fit_shared_palette, metrics, compare_native


class BaselineTests(unittest.TestCase):
    def test_seeded_controls_and_fit_are_reproducible(self):
        a=controls(seed=41); b=controls(seed=41)
        for name in a:
            np.testing.assert_array_equal(a[name],b[name])
            x=fit_shared_palette(a[name],palette_size=4,iterations=2,seed=41)
            y=fit_shared_palette(a[name],palette_size=4,iterations=2,seed=41)
            np.testing.assert_array_equal(x[0],y[0])
            np.testing.assert_array_equal(x[2],y[2])
            self.assertEqual(x[2].shape,a[name].shape)

    def test_reports_raw_and_smoothed_and_native_comparison(self):
        clip=controls(seed=7)["bar"]
        result=compare_native(clip,palette_size=3,seed=7)
        for method in ("shared_map","native_cyclic_fit"):
            self.assertEqual(set(result[method]),{"raw_rmse","smoothed_rmse"})
            self.assertTrue(np.isfinite(result[method]["raw_rmse"]))
            self.assertTrue(np.isfinite(result[method]["smoothed_rmse"]))
        self.assertGreater(result["native_fit_info"]["curves"],0)


if __name__=="__main__": unittest.main()
