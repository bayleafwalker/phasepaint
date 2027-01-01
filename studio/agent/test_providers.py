import base64
from copy import deepcopy
from io import BytesIO
import json
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from studio.agent.phasepaint import Studio
from studio.agent.providers import discover, propose


def png(array):
    data = BytesIO()
    Image.fromarray(array).save(data, "PNG")
    return data.getvalue()


def pixels(source):
    layer = source["layers"][-1]
    x, y, w, h = layer["rect"]
    canvas = np.zeros((source["height"], source["width"]), np.uint8)
    canvas[y:y+h, x:x+w] = np.frombuffer(base64.b64decode(layer["coverage"]), np.uint8).reshape(h, w)
    return canvas


class Providers(unittest.TestCase):
    def setUp(self):
        self.source = dict(version=2, id="window", width=8, height=5, clocks=[], events=[],
                           layers=[dict(kind="plate", id="wall", rect=[0, 0, 8, 5], color="#111122")])
        self.rgb = np.zeros((5, 8, 3), np.uint8)
        self.rgb[1:4, 1:3] = self.rgb[1:4, 4:6] = [255, 170, 35]
        self.image = png(self.rgb)
        self.options = dict(layer_id="glass", color="#ffaa23", points=[[1, 1]])
        self.lock = np.zeros((5, 8), np.uint8)
        self.lock[2, 1] = 255

    def test_seed_fill_and_editable_difference_through_real_studio(self):
        original = deepcopy(self.source)
        result = propose(self.source, self.image, **self.options)
        self.assertEqual(self.source, original)
        self.assertEqual(result["operations"], [])
        self.assertEqual(result["source"]["layers"][-1]["rect"], [1, 1, 2, 3])
        self.assertEqual(result["provenance"]["changedPixels"], 6)
        alternate = self.rgb.copy()
        alternate[1, 1] = alternate[3, 2] = 0
        change = propose(result["source"], self.image, layer_id="glass", provider="difference",
                         alternate=png(alternate), lock=png(self.lock))
        self.assertEqual(change["provenance"]["changedPixels"], 3)
        self.assertEqual(pixels(change["source"])[2, 1], 255)
        self.assertEqual(np.count_nonzero(pixels(result["source"])), 6)
        with TemporaryDirectory() as home:
            studio = Studio(home=home)
            project = studio.open("mail", kind="painting", source=result["source"])
            edit = project.propose("Keep the glints and pinned centre", change["operations"],
                                   protect=[[1, 2, 1, 1]])
            self.assertEqual(edit.export(), change["source"])
            self.assertNotEqual(edit.render(), project.render())
            self.assertEqual(studio.open("mail").revision, 1)
        json.dumps(change, allow_nan=False)

    def test_model_overshoot_is_clipped_after_snapping(self):
        allowed = np.full((5, 8), 255, np.uint8)
        allowed[:, 5] = 0
        with patch("studio.agent.providers._sam", return_value=(np.ones((5, 8), bool), 0.9)):
            result = propose(self.source, self.image, provider="sam2", models="fixture",
                             box=[0, 0, 8, 3], allowed=png(allowed), lock=png(self.lock), **self.options)
        expected = np.zeros_like(allowed)
        expected[1:3, 1:3] = expected[1:3, 4] = 255
        expected[2, 1] = 0
        np.testing.assert_array_equal(pixels(result["source"]), expected)

    def test_missing_models_and_invalid_prompts_fail_without_fallback(self):
        with TemporaryDirectory() as empty:
            rows = {r["id"]: r for r in discover(empty)}
            self.assertTrue(rows["connected"]["prerequisitesPresent"])
            self.assertFalse(rows["sam2"]["prerequisitesPresent"])
            with self.assertRaisesRegex(ValueError, "Missing local"):
                propose(self.source, self.image, provider="sam2", models=empty, **self.options)
        for args in (dict(points=[[8, 0]]), dict(box=[0, 0, 9, 5]), dict(layer_id="wall"),
                     dict(provider="unknown"), dict(points=[]), dict(lock=png(self.lock // 2)),
                     dict(allowed=png(np.zeros_like(self.lock))), dict(lock=png(self.lock[:, :4]))):
            with self.subTest(args=list(args)), self.assertRaises(ValueError):
                propose(self.source, self.image, **(self.options | args))
