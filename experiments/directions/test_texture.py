"""Native/reference contract for texture-derived phase tracks; run with unittest."""
import gzip
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from texture import W, H, compile_track, inverse_phase_shift, reference, selectors
from paint import pack


class TextureTests(unittest.TestCase):
    def test_inverse_phase_slope_recovers_shift_and_rejects_orthogonal_motion(self):
        h = w = 128
        y, x = np.mgrid[:h, :w]
        wavelength = 16.0
        before = 100 + 35 * np.cos(2 * np.pi * x / wavelength)
        mask = np.ones((h, w), bool)
        shifted_x = np.roll(before, 3, axis=1)
        along = inverse_phase_shift(before, shifted_x, mask, wavelength, (1, 0),
                                    bandwidth=0.25)
        self.assertAlmostEqual(along["shift_px"], 3.0, delta=0.2)
        self.assertGreater(along["coherence"], 0.98)
        self.assertEqual(along["samples"], int((h - 16) * (w - 16)))

        shifted_y = np.roll(before, 3, axis=0)
        across = inverse_phase_shift(before, shifted_y, mask, wavelength, (1, 0),
                                     bandwidth=0.25)
        self.assertAlmostEqual(across["shift_px"], 0.0, delta=0.05)
        self.assertGreater(across["coherence"], 0.98)

    def test_inverse_phase_slope_rejects_invalid_inputs(self):
        image = np.ones((32, 32))
        mask = np.ones_like(image, bool)
        with self.assertRaises(ValueError):
            inverse_phase_shift(image, image, mask, 0, (1, 0))
        with self.assertRaises(ValueError):
            inverse_phase_shift(image, image, mask, 8, (0, 0))
        with self.assertRaises(ValueError):
            inverse_phase_shift(image, image, mask, 8, (1, 0))

    def test_selectors_keep_clouds_in_upper_band(self):
        rgb = np.zeros((H, W, 3), np.uint8)
        rgb[:] = [180, 160, 200]
        masks = selectors(rgb)
        self.assertTrue(masks["clouds"][:214].any())
        self.assertFalse(masks["clouds"][214:].any())
        self.assertFalse(masks["water"].any())

    def test_native_seeks_match_reference(self):
        player = os.environ.get("PLAYER")
        if not player:
            self.skipTest("set PLAYER to the native phasepaint executable")
        y, x = np.mgrid[:H, :W]
        lum = 100 + 42*np.cos(2*np.pi*(x + 0.23*y)/28) + 12*np.cos(2*np.pi*(x+y)/9)
        rgb = np.stack((lum*.72, lum*.9, np.minimum(255,lum*1.12)), axis=-1).clip(0,255).astype(np.uint8)
        mask = (y >= 358) & (y < 650)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "demo.qfp.gz"
            env = dict(os.environ, PP_PACK_DIR=d)
            for dither in (False, True):
                track, report, _ = compile_track(rgb, mask, [7,14,28], (-.125,1.), dither=dither)
                self.assertGreater(report["animated_pixels"], 0)
                self.assertEqual(len(report["highpass_variance_share_per_band"]), 3)
                path.write_bytes(pack(rgb, [track]))
                for tick in (0, 1, 17, 96, 191, 383, 384, 777):
                    got = subprocess.run([player, "--seek", "demo", str(tick)], env=env,
                                         capture_output=True, check=True, timeout=30).stdout
                    frame = np.frombuffer(got, np.uint8).reshape(H, W, 4)[:,:,:3]
                    np.testing.assert_array_equal(frame, reference(rgb, track, tick),
                                                  err_msg=f"dither={dither}, seek {tick}")

    def test_pack_is_gzip_qfp2(self):
        y, x = np.mgrid[:H, :W]
        rgb = np.stack((x%255,y%255,(x+y)%255),axis=-1).astype(np.uint8)
        track, _, _ = compile_track(rgb, x < 20, [7], (1,0))
        self.assertTrue(gzip.decompress(pack(rgb,[track])).startswith(b"QFP2"))


if __name__ == "__main__":
    unittest.main()
