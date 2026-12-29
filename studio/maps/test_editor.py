import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

import editor
import paint


class Editing(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.frames = []
        for i in range(12):
            data = np.full((32, 64, 3), 60, np.uint8)
            data[10:20, 10 + i : 12 + i] = 220
            path = self.root / f"{i}.png"
            Image.fromarray(data).save(path)
            self.frames.append(path)

    def test_motion(self):
        state = editor.start(self.frames, 16, 40, None)
        m = editor.arrays(state)
        self.assertGreater(m["motion"][11, 13], 0)
        self.assertEqual(m["motion"][0, 0], 0)
        self.assertNotEqual(m["phase"][11, 13], m["phase"][11, 18])
        state["edits"]["motion"] = editor.encode(m["motion"] > 0)
        reopened = editor.unpack(editor.archive(state))
        self.assertEqual(state, reopened)
        self.assertEqual(editor.build(state), editor.build(reopened))

    def test_repeated_turns(self):
        one = editor.start(self.frames, 16, 40, None)
        twice = editor.start(self.frames * 2, 16, 40, None)
        self.assertEqual(twice["config"]["periods"]["motion"], 12)
        self.assertEqual(twice["maps"], one["maps"])

    def test_corruption(self):
        state = editor.start(self.frames[:1], 16, 40, None)
        state["maps"]["depth"] = "AA=="
        with self.assertRaisesRegex(ValueError, "depth"):
            editor.archive(state)

    def test_motion_recipe_and_source(self):
        state = editor.start(self.frames, 16, 40, None)
        state["recipe"]["seam"] = "broken"
        with self.assertRaisesRegex(ValueError, "motion recipe"):
            editor.archive(state)

    def test_shadow(self):
        state = editor.start(self.frames[:1], 16, 40, None)
        maps = editor.arrays(state)
        c = state["config"]
        bg = editor.decode(state["base"]).reshape(32, 64, 3)

        def shade(weather):
            return sum(
                int(mask.sum())
                for name, _, _, planes in paint.layers(bg, maps, c, weather)
                if name == "shadow"
                for mask in planes
            )

        for k in ("shadow", "light", "normal"):
            maps[k] = np.full((32, 64), 255, np.uint8)
        self.assertGreater(shade("cloud"), 0)
        self.assertEqual(shade("clear"), 0)
        for k in ("shadow", "light", "normal"):
            maps[k].fill(0)
            self.assertEqual(shade("rain"), 0)
            maps[k].fill(255)
        maps["lock"] = np.full((32, 64), 255, np.uint8)
        self.assertEqual(shade("snow"), 0)

    def test_legacy(self):
        folder = self.root / "old"
        paint.initialise(self.frames[0], folder, 16, None)
        state = editor.start([folder], 16, 40, None)
        self.assertTrue(all(editor.decode(x).all() for x in state["edits"].values()))
        self.assertEqual(
            editor.build(state), paint.compile_maps(*paint.load(folder), "snow")[0]
        )


if __name__ == "__main__":
    unittest.main()
