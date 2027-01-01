"""Positive controls for the QFP count. Set PLAYER to also check the witness on native frames."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

import qfp
sys.path.insert(0, str(Path(qfp.__file__).resolve().parents[1]/'longform'))
import paint  # noqa: E402


def strobe(at, count, first, length, period, high=255):
    """`count` pixels alternate for `length` of 384 steps and rest otherwise."""
    steps = np.zeros(384, np.int64)
    steps[first:first+length:2] = 1
    ramp = np.zeros((1, 16, 4), np.uint8)
    ramp[..., 3] = 255
    ramp[0, 1, :3] = high
    pos = np.arange(at, at+count)
    return pos, np.zeros(count, np.int64), ramp, steps, period


class QfpTests(unittest.TestCase):
    def count(self, *tracks):
        rgb = np.zeros((720, 1720, 3), np.uint8)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d, 'demo.qfp.gz')
            payload = paint.pack(rgb, tracks)
            path.write_bytes(payload)
            return payload, qfp.analyse(path)

    def test_strobe_is_found_with_its_area(self):
        _, r = self.count(strobe(5000, 40, 0, 384, 384))
        self.assertEqual((r['mostTransitionsCounted'], r['failing'], r['failingEver']), (12, 40, 40))

    def test_dim_strobe_is_not(self):
        _, r = self.count(strobe(5000, 40, 0, 384, 384, high=80))
        self.assertEqual((r['tracksCounted'], r['failing']), (1, 0))

    def test_short_bursts_meet_far_from_the_opening_loop(self):
        # 384 steps over 385 and 389 ticks: bursts coincide only when both clocks agree.
        payload, r = self.count(strobe(5000, 40, 100, 16, 385), strobe(9000, 7, 300, 16, 389))
        self.assertEqual((r['jointPeriod'], r['failing'], r['failingEver']), (385*389, 47, 47))
        self.assertGreater(r['failingAt'], 384)
        if player := os.environ.get('PLAYER'):
            with tempfile.TemporaryDirectory() as d:
                Path(d, 'demo.qfp.gz').write_bytes(payload)
                def frame(t):
                    raw = subprocess.check_output([player, '--seek', 'demo', str(t)], env={**os.environ, 'PP_PACK_DIR': d}, stderr=subprocess.DEVNULL)
                    return np.frombuffer(raw, np.uint8).reshape(-1, 4)[:, :3].astype(np.int64)
                lum = qfp.luminance(np.stack([frame(r['failingAt']+i) for i in range(13)]))
            self.assertEqual(int((qfp.chains(lum) > qfp.LIMIT).sum()), 47)


if __name__ == '__main__':
    unittest.main()
