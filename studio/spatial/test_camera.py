"""Camera, weather, editing, geometry and native playback regression checks."""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

if __package__:
    from .camera import bake, export, live, split_layers
    from .example import example
    from .scene import Stage, init, paint, panels, shift
else:
    from camera import bake, export, live, split_layers
    from example import example
    from scene import Stage, init, paint, panels, shift


class Camera(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / "stage"
        self.spec = self.folder / "spatial.json"

    def change(self, update):
        spec = json.loads(self.spec.read_text())
        update(spec)
        self.spec.write_text(json.dumps(spec))

    def branch(self):
        plate = np.full((8, 60, 3), [18, 30, 42], dtype=np.uint8)
        plate[4, 15:45] = [80, 60, 20]
        Image.fromarray(plate).save(self.root / "base.png")
        Image.fromarray((plate[:, :, 0] == 80).astype(np.uint8)*255).save(self.root / "lift.png")
        paint.initialise(self.root / "base.png", self.folder, 4, None)
        init(self.folder, self.root / "lift.png", rear=[1, 4])
        return Stage(self.folder)

    def test_exact_reveal_and_two_missing_columns(self):
        s = self.branch()
        self.assertEqual(s.states, 119)
        self.assertEqual([shift(x, [1, 4]) for x in (-6, -2, 2, 6)], [2, 1, -1, -2])
        self.assertEqual(list(np.flatnonzero(s.required[4])-s.pad),
                         [-2, -1, *range(15, 24), *range(36, 45), 60, 61])
        self.assertTrue(np.array_equal(s.frame(weather="still").pixels(), s.rgb))
        s.fill()
        s.provenance[4, [23+s.pad, 36+s.pad]] = 0
        self.assertEqual(s.missing().sum(), 2)
        for c, pose, x in [(-8, 3, 23), (8, 9, 36)]:
            view = s.frame(camera=c, sway=pose)
            self.assertEqual(view.holes.sum(), 1)
            self.assertIn(f"rear ({x}, 4)", view.inspect(np.flatnonzero(view.holes[4])[0], 4))
            with self.assertRaisesRegex(ValueError, "snapshot 0 exposes"):
                bake(s, [dict(camera=c, sway=pose)])
        s.fill()
        self.assertFalse(s.missing().any())
        self.assertFalse(s.provenance[4, 24+s.pad:36+s.pad].any())

    def test_rear_cache(self):
        if __package__:
            from .prefetch import Backing, rehearse, signature
        else:
            from prefetch import Backing, rehearse, signature
        scene = self.branch()
        with self.assertRaisesRegex(ValueError, 'missing paint'):
            rehearse(scene, [-8])
        scene.fill()
        cache = Backing(scene)
        addresses = cache.addresses(-8)
        payload = scene.back.reshape(-1, 3)[addresses].tobytes()
        pin = signature(addresses, payload)
        self.assertEqual(len(cache.addresses(8)), len(addresses))
        for camera, data in [(-8, payload[:-1]), (8, payload), (-8, bytes(len(payload)))]:
            with self.assertRaises(ValueError):
                cache.receive(camera, data, pin)
            np.testing.assert_array_equal(cache.stage.provenance, scene.source)
        cache.receive(-8, payload, pin)
        self.assertEqual(cache.stage.missing(-8), 0)
        self.assertGreater(cache.stage.missing(8), 0)
        result = rehearse(scene, [-8, 8, 0, -8])
        self.assertEqual(result['views'][-1]['rgbBytes'], 0)
        self.assertEqual(result['rgbBytes'], 3*scene.required.sum())

    def test_middle_pose_only_and_locked_crossing(self):
        s = self.branch()
        # Two separated teeth hide x=25 at both extreme offsets and miss in between.
        lift = np.zeros(s.shape, np.uint8)
        lift[4, [22, 25, 28]] = 255
        Image.fromarray(lift).save(self.folder / "lift.png")
        self.change(lambda spec: spec.update(radius=0))
        s = Stage(self.folder)
        self.assertFalse(s.frame(sway=3).holes[4, 25])
        self.assertFalse(s.frame(sway=9).holes[4, 25])
        self.assertTrue(s.frame(sway=1).holes[4, 25])
        self.assertTrue(s.required[4, 25])
        lock = np.zeros(s.shape, np.uint8)
        lock[4, 26] = 255
        Image.fromarray(lock).save(self.folder / "lock.png")
        with self.assertRaisesRegex(ValueError, "crosses lock"):
            Stage(self.folder)

    def test_restore_keeps_edits_and_rejects_bad_backing(self):
        s = self.branch()
        s.fill()
        s.back[4, 17] = [1, 2, 3]
        s.provenance[4, 17] = 3
        Image.new("RGB", (60, 8), "#123456").save(self.root / "clean.png")
        s.restore(self.root / "clean.png")
        s.save()
        fresh = Stage(self.folder)
        self.assertEqual(list(fresh.back[4, 17]), [1, 2, 3])
        self.assertEqual(list(fresh.back[4, 18]), [18, 52, 86])
        self.assertEqual(list(fresh.back[4, 16]), [18, 30, 42])
        data = json.loads(s.file.read_text())
        data["pixels"].append([0, 0, "112233", "brush"])
        s.file.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "invalid backing"):
            Stage(self.folder)

    def test_prism_face_order_and_zoom(self):
        atlas = np.arange(48).reshape(1, 48, 1)
        for face in range(4):
            start, tile, cols = panels(atlas, face*3)
            self.assertEqual(start, 0)
            self.assertEqual(cols.tolist(), list(range(12*face, 12*(face+1))))
            start, tile, cols = panels(atlas, face*3+1)
            self.assertLess(start, 0)
            self.assertEqual(set(cols//12), {face, (face+1)%4})
        s = self.branch()
        full = s.frame().pixels()
        zoom = s.frame(zoom=2, focus=[59, 7]).pixels()
        np.testing.assert_array_equal(zoom, full[-4:, -30:].repeat(2, 0).repeat(2, 1))

    def test_precipitation_tie_caps_and_world_origin(self):
        s = self.branch()
        s.fill()
        s.maps["depth"][:] = 0
        s.maps["settle"][:] = 0
        s.surfaces[0]["depth"] = 188
        def flakes(h, w, accept, weather, band, seed, wind):
            path = np.zeros((h, w), bool)
            if band == 1:
                path[4, s.radius+np.array([15, 30, 50])] = True
            return [path]*12
        with patch.object(paint, "particles", flakes):
            view = s.frame(camera=-8, sway=3, weather="snow")
        # z=188 slides six, branch slides eleven. Original x=15 is now exposed.
        self.assertEqual(list(np.flatnonzero(view.falling[4])), [21, 56])
        self.assertEqual(list(view.rgb[4, 36]), s.inks["settle"])
        self.assertEqual(list(view.rgb[4, 21]), s.inks["snow"])
        self.assertEqual(list(np.flatnonzero(view.owner[4])), list(range(26, 56)))

    def test_card_occludes_front_and_shadow_tracks(self):
        base = self.root / "base.png"
        Image.new("RGB", (36, 16), "#406080").save(base)
        front = np.zeros((16, 36, 4), np.uint8)
        front[7:10, 13:19] = [120, 22, 44, 255]
        Image.fromarray(front).save(self.root / "front.png")
        paint.initialise(base, self.folder, 9, None, self.root / "front.png")
        init(self.folder)
        Image.new("RGBA", (3, 3), "#ffc088").save(self.folder / "sign.png")
        self.change(lambda spec: spec["surfaces"].append(
            dict(id="sign", kind="card", x=14, y=7, depth=250, gain=[2, 1], shadow=[0, 5])))
        s = Stage(self.folder)
        at_rest = s.frame(weather="still")
        self.assertIn("sign (0, 0)  /  front (14, 7)", at_rest.inspect(14, 7))
        self.assertEqual(list(at_rest.rgb[12, 14]), [32, 48, 64])
        moved = s.frame(camera=3, weather="still", sway=3)
        self.assertEqual(list(moved.rgb[12, 14]), [64, 96, 128])
        self.assertEqual(list(moved.rgb[12, 8]), [32, 48, 64])
        self.assertIn("front (16, 7)", moved.inspect(14, 7))

    def test_bad_order_stale_input_and_bounds(self):
        s = self.branch()
        for bad in [dict(camera=9), dict(turn=12), dict(sample=-1), dict(zoom=0)]:
            with self.assertRaises(ValueError):
                s.frame(**bad)
        self.change(lambda spec: spec["surfaces"].append(
            dict(id="card", kind="card", depth=1, gain=[0, 1])))
        with self.assertRaisesRegex(ValueError, "far to near"):
            Stage(self.folder)
        self.change(lambda spec: spec.update(base="old"))
        with self.assertRaisesRegex(ValueError, "stale"):
            Stage(self.folder)

    def test_reflection_and_seek(self):
        s = Stage(example(self.root / "dusk"))
        s.fill()
        old = s.frame(turn=0)
        new = s.frame(turn=3)
        self.assertFalse(np.array_equal(new.rgb[55, 127], old.rgb[55, 127]))
        y = 2*78-1-55
        x = 127 + (0, 1, 0, -1)[y % 4]
        np.testing.assert_array_equal(new.rgb[y, x], new.rgb[55, 127]//2)
        self.assertIn("lamp (14, 5)", new.inspect(127, 55))
        inputs = [dict(sample=i, camera=i%25-12, weather="snow") for i in [0, 14, 29, 2**52+1]]
        forward = [s.frame(**state).pixels() for state in inputs]
        s.frame(weather="rain")
        for state, expected in zip(inputs[::-1], forward[::-1]):
            np.testing.assert_array_equal(s.frame(**state).pixels(), expected)

    @unittest.skipUnless(os.getenv("PLAYER"), "set PLAYER for native checks")
    def test_native_equals_editable_stage(self):
        s = Stage(example(self.root / "dusk"))
        s.restore(self.root / "dusk/rear.png")
        s.fill()
        track = json.loads((self.root / "dusk/pan.json").read_text())
        track[5].update(zoom=3, focus=[125, 53], turn=2)
        for sequence in [track, track[:1]]:
            folder = self.root / str(len(sequence))
            export(s, sequence, folder)
            report = json.loads((folder / "take.json").read_text())
            self.assertEqual(bake(s, sequence)[0], (folder / "demo.qfp.gz").read_bytes())
            raw = subprocess.check_output(
                [os.environ["PLAYER"], "--crop-stream", "demo", str(len(sequence)+1)],
                env=dict(os.environ, PP_PACK_DIR=str(folder)))
            frames = np.frombuffer(raw, np.uint8).reshape(len(sequence)+1, s.h, s.w, 4)
            self.assertTrue((frames[:, :, :, 3] == 255).all())
            self.assertEqual([paint.digest(f[:, :, :3].tobytes()) for f in frames],
                             report["rgb"] + report["rgb"][:1])

    def test_live_bounds_and_gaps(self):
        stage = self.branch()
        out = self.root / "live"
        with self.assertRaisesRegex(ValueError, "exposes"):
            live(stage, out, 1, 3)
        stage.fill()
        for frames, views in [(1, 4), (0, 3), (1366, 3), (241, 17), (1, 19)]:
            with self.assertRaises(ValueError):
                live(stage, out, frames, views)
        self.assertFalse(out.exists())
        live(stage, out, 1, 3)
        with self.assertRaises(FileExistsError):
            live(stage, out, 1, 3)

    def test_full_take_and_last_odd_camera_grid(self):
        if __package__:
            from .stream import camera_files
        else:
            from stream import camera_files
        stage = self.branch()
        stage.fill()
        with self.assertRaisesRegex(ValueError, "4096"):
            bake(stage, [{}]*4097)
        pack, hashes = bake(stage, [{}]*4096)
        self.assertEqual(len(hashes), 4096)
        self.assertTrue(pack)
        if os.getenv("PLAYER"):
            (self.root / "demo.qfp.gz").write_bytes(pack)
            raw = subprocess.check_output(
                [os.environ["PLAYER"], "--draw-phases", "demo", "4095", "4096"],
                env=dict(os.environ, PP_PACK_DIR=str(self.root)))
            pixels = np.frombuffer(raw, np.uint8).reshape(-1,4)
            self.assertEqual(paint.digest(pixels[:,:3].tobytes()), hashes[-1])
        out = self.root / "long"
        live(stage, out, 1365, 3, "snow", 4)
        files = camera_files(out)
        manifest = json.loads(next(v[1] for k,v in files.items() if k.endswith("/pages.json")))
        self.assertEqual(manifest["step"], 11)
        self.assertEqual(len(manifest["groups"]), 373)
        self.assertNotIn("/demo.qfp.gz", files)
        with self.assertRaisesRegex(ValueError, "Too many groups"):
            camera_files(out, step=10)
        with self.assertRaisesRegex(ValueError, "budget"):
            camera_files(out, budget=1)
        path = out / "camera.json"
        profile = json.loads(path.read_text())
        for fields, message in [({"frames":1366},"profile"), ({"cameras":[0,0,1]},"profile"),
                                ({"pack":"0"*64},"edition")]:
            path.write_text(json.dumps({**profile,**fields}))
            with self.assertRaisesRegex(ValueError, message):
                camera_files(out)

    def test_stationary_runs_fit_layer_budget(self):
        # Shared spans get their own layer if worthwhile and there is room.
        common = paint.words(1, 3, 5, 6, 9, 20)
        sequence = [common+paint.words(40+i, 41+i) for i in range(12)]
        static, changing = split_layers({1: sequence}, 3)
        self.assertEqual(static, (1, 1, [common]*3))
        self.assertEqual(changing, (1, 0, [x[len(common):] for x in sequence]))
        packed = list(split_layers({i: sequence for i in range(64)}, 3))
        self.assertEqual(len(packed), 64)
        self.assertTrue(all(c == 0 and p == sequence for _, c, p in packed))

    @unittest.skipUnless(os.getenv("PLAYER"), "set PLAYER for native checks")
    def test_live_native_seeks_and_default_clock(self):
        stage = Stage(example(self.root / "dusk"))
        stage.restore(self.root / "dusk/rear.png")
        stage.fill()
        out = self.root / "live"
        live(stage, out, 12, 25, "snow", 4)
        spec = json.loads((out / "camera.json").read_text())
        self.assertEqual(spec["cameras"], list(range(-12, 13)))
        env = dict(os.environ, PP_PACK_DIR=str(out))
        def draw(mode, *args):
            raw = subprocess.check_output([os.environ["PLAYER"], mode, "demo", *map(str, args)], env=env)
            frames = np.frombuffer(raw, np.uint8).reshape(-1, stage.h, stage.w, 4)
            self.assertTrue((frames[:, :, :, 3] == 255).all())
            return [paint.digest(f[:, :, :3].tobytes()) for f in frames]
        self.assertEqual(draw("--crop-stream", 13), spec["rgb"][12::25]+[spec["rgb"][12]])
        for t, c in [(11, 24), (1, 0), (6, 11), (0, 12), (0, 13), (12, 0)]:
            expected = spec["rgb"][t%12*25+c]
            self.assertEqual(draw("--draw-phases", t*25+c, 300, c, 25), [expected])
        self.assertNotEqual(draw("--draw-phases", 0, 300, 24, 25), [spec["rgb"][0]])

    @unittest.skipUnless(os.getenv("DISPLAY"), "set DISPLAY for Tk interaction")
    def test_editor(self):
        if __package__:
            from .editor import Desk, tk
        else:
            from editor import Desk, tk
        s = self.branch()
        root = tk.Tk()
        self.addCleanup(root.destroy)
        desk = Desk(root, s)
        root.update()
        desk.pan(-8)
        desk.controls["sway"].set(3)
        root.update()
        left, top, w, h = desk.rect
        desk.canvas.event_generate("<Button-1>", x=left+int(25.5*w/60), y=top+int(4.5*h/8))
        root.update()
        self.assertEqual(s.provenance[4, 25], 3)
        desk.fill()
        self.assertFalse(s.missing().any())
        desk.undo()
        self.assertTrue(s.missing().any())
        desk.save()
        self.assertEqual(Stage(self.folder).provenance[4, 25], 3)
        desk.weather.set("snow")
        desk.controls["zoom"].set(3)
        desk.append()
        root.update()
        self.assertEqual(desk.track[0]["camera"], -8)
        self.assertEqual(desk.track[0]["zoom"], 3)
        desk.track *= 4095
        desk.append()
        desk.append()
        self.assertEqual(len(desk.track), 4096)
        self.assertIn("full", desk.count.get())


if __name__ == "__main__":
    unittest.main()
