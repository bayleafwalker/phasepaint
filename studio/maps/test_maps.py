import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
import paint
import review
from PIL import Image


class MapTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = self.root / "maps"
        self.bg = np.full((48, 96, 3), [26, 36, 45], np.uint8)
        self.bg[23:] = [18, 84, 89]
        self.bg[30:34, 16:40] = [100, 150, 214]
        self.front = np.zeros((48, 96, 4), np.uint8)
        self.front[6:30, 18:76] = [64, 121, 90, 255]
        self.front[30:42, 44:49] = [81, 37, 35, 255]
        self.front[9:17, 42:48] = 0
        Image.fromarray(self.bg).save(self.root / "bg.png")
        Image.fromarray(self.front).save(self.root / "front.png")
        paint.initialise(
            self.root / "bg.png", self.project, 23, None, self.root / "front.png"
        )

    def test_motion_and_tops(self):
        bg, m, _c = paint.load(self.project)
        np.testing.assert_array_equal(bg, self.bg)
        self.assertEqual(m["cap"][6, 34], 255)
        self.assertEqual(m["cap"][7, 34], 0)
        self.assertEqual(m["cap"][17, 44], 255)
        self.assertEqual(m["cap"][14, 44], 0)
        self.assertTrue(m["motion"][30, 24])
        self.assertFalse(m["motion"][:23].any())
        self.assertTrue((m["depth"][0] == 0).all())
        self.assertTrue((m["depth"][-1] > 188).all())
        self.assertTrue(m["settle"][22].all())
        self.assertEqual(len(np.unique(m["phase"])), 256)

    def test_edit_isolation_lock_and_repeatability(self):
        bg, m, c = paint.load(self.project)
        a = paint.compile_maps(bg, m, c, "snow")
        m["rain"].fill(0)
        self.assertEqual(a, paint.compile_maps(bg, m, c, "snow"))
        m["snow"].fill(0)
        self.assertNotEqual(a, paint.compile_maps(bg, m, c, "snow"))
        m["lock"][:, :10] = 255
        for name, _, _, planes in paint.layers(bg, m, c, "snow"):
            if name == "base" or name.startswith("ink-"):
                continue
            for plane in planes:
                self.assertFalse(plane[:, :10].any(), name)

    def test_masks_and_metadata_fail_loudly(self):
        for key, value, error in [
            ("cap", 255, "outside foreground"),
            ("lock", 22, "binary"),
            ("lock", 255, "crosses lock"),
        ]:
            path = self.project / (key + ".png")
            old = path.read_bytes()
            Image.new("L", (96, 48), value).save(path)
            with self.assertRaisesRegex(ValueError, error):
                paint.load(self.project)
            path.write_bytes(old)
        path = self.project / "maps.json"
        c = json.loads(path.read_text())
        for field, value, error in [
            ("sway", [42] * 12, "clips"),
            ("periods", {}, "periods"),
            ("base", "wrong", "base painting"),
        ]:
            path.write_text(json.dumps({**c, field: value}))
            with self.assertRaisesRegex(ValueError, error):
                paint.load(self.project)
        path.write_text(json.dumps(c))
        Image.new("L", (94, 48)).save(self.project / "depth.png")
        with self.assertRaisesRegex(ValueError, "depth"):
            paint.load(self.project)

    def test_depth_and_material_ownership(self):
        bg, m, c = paint.load(self.project)
        m["depth"][:, :32] = 96
        m["depth"][:, 32:64] = 188
        m["depth"][:, 64:] = 248
        for weather in ("rain", "snow"):
            stack = {}
            for name, _, _, planes in paint.layers(bg, m, c, weather):
                if name.startswith(weather + "-"):
                    stack[name] = np.logical_or.reduce(list(planes))
            self.assertFalse(stack[weather + "-96"].any())
            self.assertTrue(stack[weather + "-188"][:, :32].any())
            self.assertFalse(stack[weather + "-188"][:, 32:].any())
            self.assertTrue(stack[weather + "-248"][:, 32:64].any())
            self.assertFalse(stack[weather + "-248"][:, 64:].any())

    def test_still_and_opacity_control(self):
        paint.initialise(self.root / "bg.png", self.root / "bare", 23, None)
        bg, m, c = paint.load(self.root / "bare")
        m["lock"].fill(255)
        clear, _ = paint.compile_maps(bg, m, c, "clear")
        self.assertEqual(clear, paint.compile_maps(bg, m, c, "rain")[0])
        frame = np.dstack((bg, m["lock"]))
        review.verify_frame(frame, bg, m["lock"] != 0, 4)
        frame[2, 5, 0] ^= 1
        with self.assertRaisesRegex(ValueError, "sample 4, x=5, y=2"):
            review.verify_frame(frame, bg, m["lock"] != 0, 4)

    @unittest.skipUnless(os.getenv("PLAYER"), "set PLAYER for native checks")
    def test_real_ownership_and_wrap(self):
        bg, m, c = paint.load(self.project)
        m["depth"].fill(0)
        m["motion"].fill(0)
        m["settle"].fill(0)
        m["cloud"].fill(0)
        m["lock"][:, :9] = 255
        c["periods"]["snow"] = 48
        cap = m["cap"] != 0
        owner = self.front[:, :, 3] != 0
        snow = [
            list(
                paint.particles(
                    48, 96, np.ones_like(owner), "snow", i, c["seed"], m["wind"]
                )
            )
            for i in range(3)
        ]
        samples = 241  # 48 and 60 meet at 240, then include the seam.
        program, _ = paint.compile_maps(bg, m, c, "snow")
        (self.root / "demo.qfp.gz").write_bytes(program)
        result = subprocess.run(
            [os.environ["PLAYER"], "--crop-stream", "demo", str(samples)],
            env=dict(os.environ, PP_PACK_DIR=str(self.root)),
            check=True,
            capture_output=True,
            timeout=60,
        )
        frames = np.frombuffer(result.stdout, np.uint8).reshape(samples, 48, 96, 4)
        np.testing.assert_array_equal(frames[0], frames[-1])
        hidden = near = revealed = 0
        for t, frame in enumerate(frames):
            expected = bg.copy()
            slot = t % 48 // 4
            dx = c["sway"][t % 60 // 5]
            solid = np.roll(owner, dx, axis=1)
            far = snow[0][slot] | snow[1][slot]
            close = snow[2][slot]
            hidden += int((far & solid & ~close).sum())
            near += int((close & solid).sum())
            revealed += int((owner & ~solid & ~far & ~close).sum())
            expected[far] = [225, 236, 245]
            expected[solid] = np.roll(self.front, dx, axis=1)[solid, :3]
            expected[np.roll(cap, dx, axis=1)] = [198, 218, 228]
            expected[close] = [225, 236, 245]
            expected[:, :9] = bg[:, :9]
            np.testing.assert_array_equal(
                frame[:, :, :3], expected, err_msg=f"sample {t}"
            )
        self.assertGreater(min(hidden, near, revealed), 0)


if __name__ == "__main__":
    unittest.main()
