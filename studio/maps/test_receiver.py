"""One cutout passing through shelter, a masked bank and a protected pixel."""

import copy
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import editor
import numpy as np
from PIL import Image


def fixture(root):
    bg = np.full((32, 64, 3), 24, np.uint8)
    front = np.zeros((32, 64, 4), np.uint8)
    front[8:11, 20:30] = [80, 180, 120, 255]
    Image.fromarray(bg).save(root / "bg.png")
    Image.fromarray(front).save(root / "front.png")
    state = editor.start([root / "bg.png"], 16, 40, root / "front.png")
    state["config"]["mirror"] = 16
    state["weather"] = "rain"
    for name in (
        "motion",
        "shadow",
        "cloud",
        "settle",
        "snow",
        "rain",
        "lock",
        "pool",
        "depth",
    ):
        plane = np.full(bg.shape[:2], 255 if name in ("depth", "pool") else 0, np.uint8)
        if name in ("snow", "rain"):
            plane[:, 25:] = 255
        elif name == "pool":
            plane[:, 22] = 0
            state["edits"][name] = editor.encode((plane == 0).astype("B"))
        elif name == "lock":
            plane[23, 28] = 255
        state["maps"][name] = editor.encode(plane)
    return state


class Receiver(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.state = fixture(self.root)

    def test_roundtrip(self):
        s = self.state
        saved = editor.unpack(editor.archive(s))
        self.assertEqual(saved["edits"], s["edits"])
        self.assertEqual(editor.lighting(saved), editor.lighting(s))
        self.assertTrue((editor.decode(editor.suggest(saved)["pool"]) == 255).all())
        s["config"]["mirror"] = 0
        baseline = editor.build(s)
        del s["config"]["mirror"], s["edits"]["pool"], s["maps"]["pool"]
        self.assertEqual(baseline, editor.build(s))

    def test_reject(self):
        for v in (-1, 32, 1.5, True, None):
            s = copy.deepcopy(self.state)
            s["config"]["mirror"] = v
            with self.assertRaisesRegex(ValueError, "invalid waterline"):
                editor.build(s)
        del self.state["maps"]["pool"]
        with self.assertRaisesRegex(ValueError, "missing or unknown maps"):
            editor.lighting(self.state)

    @unittest.skipUnless(os.getenv("PLAYER"), "set PLAYER to exercise native Blood")
    def test_frames(self):
        s = self.state
        q = np.zeros((12, 5, 2), "<u4")
        q[:, :, 1] = 12
        q[:, 4, 0] = np.arange(12)
        for weather in ("rain", "snow", "clear", "cloud"):
            s["weather"] = weather
            (self.root / "demo.qfp.gz").write_bytes(editor.build(s))
            data = subprocess.check_output(
                [os.environ["PLAYER"], "--phase-stream", "demo", "12"],
                input=q.tobytes(),
                env=dict(os.environ, PP_PACK_DIR=str(self.root), PP_EVENT_LOG=""),
            )
            frames = np.frombuffer(data, "B").reshape(12, 32, 64, 4)
            expected = np.full_like(frames, 24)
            expected[:, :, :, 3] = 255
            for i, dx in enumerate(s["config"]["sway"]):
                for x in range(20 + dx, 30 + dx):
                    ink = np.array([80, 180, 120])
                    if weather == "rain" and x >= 25:
                        ink = (69 * ink + 16 * np.array([145, 171, 191]) + 50) // 100
                    expected[i, 8:11, x, :3] = ink
                    if weather == "snow":
                        cap = frames[i, 8, x, :3]
                        if x - dx not in (24, 25):
                            np.testing.assert_array_equal(
                                cap, [198, 218, 228] if x - dx > 25 else ink
                            )
                        # Partial dwell is dithered once, then follows this local pixel.
                        np.testing.assert_array_equal(cap, frames[0, 8, x - dx, :3])
                        expected[i, 8, x, :3] = cap
                    if x != 22:
                        for y in range(8, 11):
                            if (y, x) != (8, 28):
                                expected[i, 31 - y, x, :3] = (
                                    55 * expected[i, y, x, :3].astype(int)
                                    + 15 * np.array([141, 212, 205])
                                    + 50
                                ) // 100
            np.testing.assert_array_equal(frames, expected, err_msg=weather)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--fixture":
        with tempfile.TemporaryDirectory() as tmp:
            state = fixture(Path(tmp))
            Path(sys.argv[2]).write_bytes(editor.lighting(state))
            Path(sys.argv[2]).with_suffix(".zip").write_bytes(editor.archive(state))
    else:
        unittest.main()
