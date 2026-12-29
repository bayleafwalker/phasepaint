"""Cross-check editable shared clocks, their compiled poses and failure cases."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from daylight import ROOT, individual, scan, validate_ownership
from falls import compile_shot, encode
from falls_share import fit, merge, read_links
from path_profile import projection

MODULE = ROOT / "studio/current/current.wasm"


class Shared(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.folder = Path(work.name)
        self.path = self.folder / "paths.json"

    def write(self, paths):
        self.path.write_text(json.dumps({"version": 1, "paths": paths}))

    def test_bad_links(self):
        for v in (
            [1, 1, 2],
            [1, 3, 2],
            [2, 2, 2],
            [1, True, 3],
            [1, 2],
            [1, 0, 3],
            [1, 2, 4],
        ):
            self.write(v)
            with self.assertRaises(ValueError):
                read_links(self.path, 3)
        self.path.write_bytes(b" " * 4097)
        with self.assertRaisesRegex(ValueError, "oversize"):
            read_links(self.path, 3)
        with self.assertRaisesRegex(ValueError, "--fit-shared requires"):
            compile_shot(None, self.folder / "out", None, fit_shared=True)
        with self.assertRaisesRegex(ValueError, "--braid-samples"):
            compile_shot(None, self.folder / "out", None, share_paths=self.path)

    def test_interleaved(self):
        self.write([1, 3, 3, 1])
        lengths = [8, 9, 10, 11]
        report = {
            "primary": lengths,
            "periods": [24, 25, 26, 27],
            "passages": [{}, {}, {}, {}],
        }
        ids, sizes, routes, weights, margins = merge(
            self.path, np.arange(4), lengths, list("abcd"), report, [1, 7, 9]
        )
        self.assertEqual(
            (ids.tolist(), sizes, routes, weights, margins),
            ([0, 1, 1, 0], [8, 10], ["a", "c"], [2, 2], [9]),
        )
        np.testing.assert_array_equal(projection(report, self.folder), ids)
        self.write([1, 1, 3, 1])
        with self.assertRaisesRegex(ValueError, "metadata"):
            projection(report, self.folder)

    def test_diagonal(self):
        # The two sides are always identical on one clock. Treating them
        # as independently seekable creates two impossible poses per light.
        rgb = np.array([[[0, 0, 0]], [[255, 255, 255]]], np.uint8)
        linked = scan(rgb, rgb, rgb, rgb, MODULE, shared=True)
        free = scan(rgb, rgb, rgb, rgb, MODULE)
        self.assertEqual(
            (linked["above"], linked["pairs"], free["above"], free["pairs"]),
            (0, 2048, 2048, 4096),
        )
        self.assertEqual(
            individual(rgb, rgb, rgb, rgb, MODULE, shared=True)["edgesAbove"], 0
        )
        self.assertEqual(individual(rgb, rgb, rgb, rgb, MODULE)["edgesAbove"], 1)

    def test_wrong_owner(self):
        base = np.zeros((1, 3, 3), np.uint8)
        a = np.array([[[0, 0, 0]], [[1, 1, 0]]], np.uint8)
        b = np.array([[[0, 0, 1]], [[0, 0, 0]]], np.uint8)
        inks = np.array([[127, 127, 127]], np.uint8)
        blob, _ = encode(base, [(inks, a), (inks, b)], 12)
        validate_ownership(blob, [2, 2], np.array([[0, 0, 1]]))
        with self.assertRaisesRegex(ValueError, "outside ownership"):
            validate_ownership(blob, [2, 2], np.array([[0, 1, 1]]))

    def test_fitting(self):
        inks = np.array([[20, 20, 20], [80, 80, 80], [135, 135, 135]], np.uint8)
        base = np.zeros((1, 2, 3), np.uint8)
        cut = np.array([[0, 1]])
        owners = np.zeros_like(cut)
        original = np.array([[[1, 1]], [[2, 3]]], np.uint8)
        clip = inks[original - 1].copy()
        clip[:, :, 1] = clip[:, :, 0]

        def run(held):
            label = original.copy()
            fit(clip, clip, [np.arange(2)], cut, owners, base, [(inks, label)], held)
            return label

        np.testing.assert_array_equal(run(np.ones_like(cut, bool)), original)
        # 60/115 would violate the temporal RMS floor, forcing a lock.
        np.testing.assert_array_equal(run(None), original)
        inks[2] = 125
        result = run(None)
        self.assertTrue((result[:, :, 0] == result[:, :, 1]).all())
        self.assertFalse(np.array_equal(result[0], result[1]))


if __name__ == "__main__":
    unittest.main()
