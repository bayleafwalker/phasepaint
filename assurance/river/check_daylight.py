"""Small independent oracle, hostile inputs and optional camera evidence checks."""

import argparse
import gzip
import json
import os
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
from dwell import summarize, schedule
from daylight import (
    ROOT,
    camera_samples,
    digest,
    grade,
    individual,
    interfaces,
    ownership,
    read,
    scan,
    validate_ownership,
)

HERE = Path(__file__).resolve().parent
MODULE = ROOT / "studio/current/current.wasm"


class Checks(unittest.TestCase):
    def test_dwell(self):
        with self.assertRaises(ValueError):
            summarize(np.zeros((0, 3), bool))
        rows = schedule([2, 3], MODULE)
        self.assertEqual(rows[1].tolist(), [0, 1, 1])
        self.assertEqual(rows[-1, 0], 1023)
        dark = np.zeros((1, 2, 3), np.uint8)
        a = np.repeat(dark, 2, axis=0)
        a[1, 0] = 255
        a[0, 1] = 2
        path = np.array([[0, i, 0] for i in [1, 0, 1, 1, 1]])
        got = individual(dark, dark, a, dark, MODULE, path)["playback"]
        self.assertEqual(got["longest"], dict(edge=0, start=2, ticks=3))
        self.assertEqual(got["edgeTicks"], 5)
        self.assertEqual(got["sumPositive"], 1022)
        self.assertEqual(got["aboveFive"]["edgeTicks"], 4)
        self.assertIsNone(summarize(np.zeros((2, 1), bool))["longest"])

    def test_exact(self):
        # Unequal periods and a duplicated corner. Direct subtraction of
        # every individual RGB component is independent of the Gram matrix.
        rng = np.random.default_rng(42)
        x, y, u, v = [
            rng.integers(0, 256, (n, 7, 3), dtype=np.uint8) for n in (3, 3, 4, 5)
        ]
        u[:, 2] = u[:, 3]
        got = scan(x, y, u, v, MODULE)
        table, indices = grade(np.concatenate([x, y, u, v]), MODULE)
        a, b, c, d = np.split(
            table[:, indices].astype(np.int64).reshape(1024, 15, -1), [3, 6, 10], axis=1
        )
        limit = ((a - b) ** 2).sum(-1).max(-1)
        actual = ((c[:, :, None, :] - d[:, None, :, :]) ** 2).sum(-1)
        exceeds = actual > limit[:, None, None]
        self.assertTrue(exceeds.any() and not exceeds.all())
        self.assertEqual(got["above"], int(exceeds.sum()))
        self.assertEqual(got["slots"], int(exceeds.any((1, 2)).sum()))
        self.assertEqual(got["pairs"], 1024 * 4 * 5)
        score = np.sqrt(actual / 21) - np.sqrt(limit[:, None, None] / 21)
        worst = got["worst"]
        self.assertEqual(
            (worst["slot"], worst["a"], worst["b"]),
            np.unravel_index(score.argmax(), score.shape),
        )
        self.assertAlmostEqual(worst["margin"], float(score.max()))
        detail = individual(x, y, u, v, MODULE)
        direct = ((c.reshape(1024, 4, 1, 7, 3) - d.reshape(1024, 1, 5, 7, 3)) ** 2).sum(
            -1
        )
        original = ((a - b).reshape(1024, 3, 7, 3) ** 2).sum(-1).max(1)
        delta = np.sqrt(direct.max((1, 2)) / 3) - np.sqrt(original / 3)
        self.assertEqual(detail["edgesAbove"], int((delta > 0).any(0).sum()))
        self.assertEqual(detail["gradesAbove"], int((delta > 0).sum()))
        self.assertAlmostEqual(detail["worst"]["margin"], float(delta.max()))
        self.assertEqual(scan(x, y, x[:1], y[:1], MODULE)["above"], 0)

    def test_individual(self):
        # The second edge lowers the aggregate while the first becomes sharper.
        def rgb(r):
            return np.array([[[r, r, r], [100, 100, 100]]], dtype=np.uint8)

        left = rgb(100)
        right = np.array([[[100] * 3, [0] * 3]], dtype=np.uint8)
        output = np.concatenate((left, rgb(105)))
        self.assertEqual(scan(left, right, left, output, MODULE)["above"], 0)
        local = individual(left, right, left, output, MODULE)
        self.assertEqual(local["edgesAbove"], 1)
        self.assertEqual(local["worst"]["edge"], 0)
        self.assertEqual(local["worst"]["b"], 1)
        self.assertEqual(individual(left, right, left, left, MODULE)["edgesAbove"], 0)

    def test_limit(self):
        # Two pixels part only in the later passage. The recording must pass
        # its own limit, so that passage has to count.
        clip = np.zeros((6, 1, 2, 3), np.uint8)
        clip[4, 0, 1] = 90
        info = {
            "startSample": 1,
            "primary": [2, 2],
            "passages": [{"spans": [[1, 3]]}, {"spans": [[1, 3], [3, 5]]}],
        }
        played = camera_samples(info, clip)
        first = camera_samples(info, clip, "first")
        self.assertEqual((played.tolist(), first.tolist()), ([1, 2, 3, 4], [1, 2]))
        film = clip[played].reshape(4, 2, 3)

        def above(samples):
            limit = clip[samples].reshape(len(samples), 2, 3)
            return individual(
                limit[:, :1],
                limit[:, 1:],
                film[:, :1],
                film[:, 1:],
                MODULE,
                shared=True,
            )["edgesAbove"]

        self.assertEqual((above(played), above(first)), (0, 1))
        del info["passages"]
        self.assertEqual(camera_samples(info, clip).tolist(), [1, 2])
        for spans in ([[2, 2]], [[-1, 2]], [[3, 7]]):
            with self.assertRaisesRegex(ValueError, "invalid passage"):
                camera_samples({**info, "passages": [{"spans": spans}]}, clip)
        with self.assertRaisesRegex(ValueError, "unknown limit"):
            camera_samples(info, clip, "second")

    def test_ownership(self):
        # The endpoints of a span agree, its interior is an island.
        words = [
            0x3142464C,
            3,
            1,
            12,
            2,
            1,
            0,
            0xFF556677,
            2,
            1,
            0,
            3,
            1,
            0,
            0xFF123456,
            0,
            2,
            20,
            22,
            22,
            0,
            3,
        ]
        blob = gzip.compress(struct.pack("<22I", *words))
        validate_ownership(blob, [2, 3], np.array([[0, 0, 0]]))
        with self.assertRaisesRegex(ValueError, "outside ownership"):
            validate_ownership(blob, [2, 3], np.array([[0, 1, 0]]))
        with self.assertRaisesRegex(ValueError, "clock"):
            validate_ownership(blob, [2, 4], np.array([[0, 0, 0]]))
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            (folder / "binding.json").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "map digest"):
                ownership(
                    folder,
                    {
                        "primary": [2, 3],
                        "maps": {"digests": {"binding.json": "0" * 64}},
                    },
                    None,
                )

    def test_exterior(self):
        ref = np.zeros((2, 2, 3, 3), np.uint8)
        ref[1] = 100
        edges = list(interfaces(ref, np.array([[0, 2, 1], [0, 2, 1]])))
        self.assertEqual([(i, j) for i, j, _, _ in edges], [(0, 2), (1, 2)])
        a = np.zeros((3, 6, 4), np.uint8)
        b = a.copy()
        b[0, 0, 0] = 1
        self.assertEqual(exterior(a, b, edges)["pixels"], 1)
        with self.assertRaisesRegex(ValueError, "exterior"):
            exterior(a, b, edges[1:])

    def test_evidence(self):
        records = json.loads((HERE / "daylight-results.json").read_text())
        for name, (total, failed) in {
            "islands": (78113792, 17649),
            "islands-day": (78113792, 0),
            "editable": (82591744, 81951),
            "sunlight": (82591744, 0),
            "graded": (82591744, 393),
        }.items():
            rows = records[name]["joins"]
            self.assertEqual(sum(r["pairs"] for r in rows), total)
            self.assertEqual(sum(r["above"] for r in rows), failed)
            self.assertEqual(len(rows), 4)
            self.assertEqual(max(r["worst"]["margin"] for r in rows) > 0, failed > 0)


def exterior(a, b, edges):
    boundary = np.zeros(a.shape[1], bool)
    for _, _, p, q in edges:
        boundary[p] = boundary[q] = True
    changed = (a != b).any(-1)
    if changed[:, ~boundary].any():
        raise ValueError("exterior pixel changed")
    return {
        "frames": len(a),
        "boundary": int(boundary.sum()),
        "pixels": int(changed.any(0).sum()),
        "changes": int(changed.sum()),
    }


def compare(args):
    a, b = args.compare
    reports = [json.loads((folder / "report.json").read_text()) for folder in (a, b)]
    left, right = reports
    for key in ["periods", "captureSHA256", "startSample", "maps"]:
        if left[key] != right[key]:
            raise ValueError("comparison must preserve " + key)
    clip = read(args.source, 320, left["braidSamples"], 12, 0)
    if digest(clip) != left["captureSHA256"]:
        raise ValueError("wrong source")
    ref, regions = ownership(a, left, clip)
    frames = []
    for info, folder in zip(reports, (a, b)):
        if digest((folder / "demo.qfp.gz").read_bytes()) != info["packSHA256"]:
            raise ValueError("wrong pack")
        count = max(info["periods"])
        raw = subprocess.check_output(
            [args.player, "--crop-stream", "demo", str(count)],
            env=dict(os.environ, PP_PACK_DIR=str(folder.resolve()), PP_EVENT_LOG=""),
        )
        frames.append(np.frombuffer(raw, np.uint8).reshape(count, 180 * 320, 4))
    print(json.dumps(exterior(*frames, list(interfaces(ref, regions)))))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("BASE", "TUNED"))
    parser.add_argument("--source", type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    args = parser.parse_args()
    if args.compare:
        compare(args)
    else:
        unittest.main(argv=["check_daylight"])
