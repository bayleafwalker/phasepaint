"""Exercise contact geometry and native sweeps against the original clock paths."""

import argparse
import json
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np
from daylight import digest, ownership, read, validate_ownership
from falls_contact import assign, localize
from falls_dwell_check import delivery
from path_profile import by_clock_pair, physical, union_borders
from revision import make, restore


def doc(*items):
    return {"version": 1, "contacts": list(items)}


def strip(depth=2, **options):
    return dict(leader=1, follower=2, width=depth, **options)


class Contacts(unittest.TestCase):
    def setUp(self):
        self.ids = (np.indices((6, 8))[1] >= 3).astype(np.uint8)

    def test_corner(self):
        ids = self.ids.copy()
        ids[2, 3] = 0
        target = localize(doc(strip()), ids, 2)
        # Growth from a single protrusion cannot travel diagonally.
        self.assertEqual(target[:, 5].tolist(), [1, 1, 0, 1, 1, 1])
        self.assertTrue((target[:, :5] == 0).all())

    def test_partial(self):
        target = localize(doc(strip(rect=[3, 1, 5, 3])), self.ids, 2)
        want = self.ids.copy()
        want[1:4, 3:5] = 0
        np.testing.assert_array_equal(target, want)
        src = np.zeros((2, 6, 8, 3), np.uint8)
        src[1] = 100
        combined = union_borders(src, self.ids, [target, target])
        self.assertEqual(sum(len(p) for _, _, p, q in combined), 13)
        rows = list(by_clock_pair(src, self.ids, target))
        self.assertEqual(sum(len(p) for a, b, i, j, p, q in rows if i == j), 3)
        self.assertEqual(sum(len(p) for a, b, i, j, p, q in rows if a == b), 7)

    def test_bad_contacts(self):
        for config in [
            doc(),
            doc(strip(True)),
            doc(strip(0)),
            doc(strip(5)),
            doc(strip(rect=[3, 4, 9, 2])),
            doc(strip(rect=[5, 2, 2, 1])),
            doc(strip(), strip(1)),
            doc(strip(), {"leader": 2, "follower": 1, "width": 1}),
        ]:
            with self.assertRaises(ValueError):
                localize(config, self.ids, 2)

    def test_bound_map(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            plan = folder / "input.json"
            plan.write_text(json.dumps(doc(strip())))
            report = {"periods": [17, 18], "primary": [8, 9]}
            files = {}
            expected = assign(plan, self.ids, 2, report, files)
            for name, data in files.items():
                (folder / name).write_bytes(data)
            np.testing.assert_array_equal(physical(report, folder, self.ids), expected)
            path = folder / "contacts.json"
            path.write_text(json.dumps(doc(strip(1))))
            with self.assertRaisesRegex(ValueError, "digest"):
                physical(report, folder, self.ids)
            report["contactPaths"]["digests"]["contacts.json"] = digest(
                path.read_bytes()
            )
            with self.assertRaisesRegex(ValueError, "physical map"):
                physical(report, folder, self.ids)


def sweep(args):
    from check_anchors import isolate

    control, *edits = args.folders
    baseline = json.loads((control / "report.json").read_text())
    clip = read(args.source, 320, baseline["braidSamples"], 12, 0)
    if digest(clip) != baseline["captureSHA256"]:
        raise ValueError("wrong recording")
    _ref, regions = ownership(control, baseline, clip)
    payload = (control / "demo.qfp.gz").read_bytes()
    if digest(payload) != baseline["packSHA256"]:
        raise ValueError("wrong reference")
    results = []
    for folder in [control, *edits]:
        info = json.loads((folder / "report.json").read_text())
        if any(
            info[k] != baseline[k]
            for k in [
                "maps",
                "primary",
                "periods",
                "captureSHA256",
                "startSample",
                "passages",
                "loopTicks",
            ]
        ):
            raise ValueError("different clock paths or authored masks")
        target = physical(info, folder, regions)
        blob = (folder / "demo.qfp.gz").read_bytes()
        if digest(blob) != info["packSHA256"]:
            raise ValueError("wrong painting")
        validate_ownership(blob, info["periods"], target)
        counts, frames = isolate(args.player, folder, target, info["periods"])
        moving = (frames != frames[0]).any((0, 3))
        if folder == control:
            before = moving
        row = {
            "pack": digest(blob),
            "periods": info["periods"],
            "loop": info["loopTicks"],
            "transfers": delivery(blob),
            "movingPerClock": [sum(c) for c in counts],
            "movedToLeader": int(((regions != target) & moving).sum()),
            "lost": int((before & ~moving).sum()),
            "gained": int((~before & moving).sum()),
        }
        if folder != control:
            with unittest.TestCase().assertRaisesRegex(ValueError, "outside ownership"):
                validate_ownership(blob, info["periods"], regions)
            patch = make(payload, blob)
            if restore(payload, patch, bytes.fromhex(digest(patch))) != blob:
                raise ValueError("patch recovery failed")
            row["patchBytes"] = len(patch)
        results.append(row)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--source", type=Path)
    parser.add_argument("folders", type=Path, nargs="*")
    args = parser.parse_args()
    if args.folders or args.source:
        if len(args.folders) < 2 or not args.source:
            parser.error("expected --source, control and edited folders")
        print(json.dumps(sweep(args), indent=2))
    else:
        unittest.main(argv=["check_contacts"])
