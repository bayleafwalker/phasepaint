import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from studio.agent.backing import Stage, apply, mask, prepare, sources
from studio.spatial.example import example


class Backing(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.folder = example(root / 'dusk')
        self.request, self.result = root / 'request', root / 'result'
        self.plate, self.lock = root / 'plate.png', root / 'lock.png'
        self.stage = Stage(self.folder)
        self.size = self.stage.back.shape[1::-1]
        Image.new('RGB', self.size, '#ff0088').save(self.plate)

    def test_exact_mask_and_bounded_import(self):
        original = sources(self.stage)
        request = prepare(self.folder, self.request)
        self.assertEqual((request['poses'], request['missing']), (2100, 1841))
        holes = self.stage.missing()
        np.testing.assert_array_equal(mask(self.request / 'missing.png', self.size), holes)
        Image.new('L', self.size, 255).save(self.request / 'allowed.png')
        report = apply(self.folder, self.request, self.plate, self.result)
        self.assertEqual(report['remaining'], 0)
        fresh = Stage(self.result)
        self.assertEqual(sources(Stage(self.folder)), original)
        np.testing.assert_array_equal(fresh.back[~holes], self.stage.back[~holes])
        self.assertTrue((fresh.back[holes] == [255, 0, 136]).all())
        self.assertFalse(any(fresh.missing(c) for c in fresh.views))
        with self.assertRaises(FileExistsError):
            apply(self.folder, self.request, self.plate, self.result)

    def test_locks_and_existing_brush(self):
        y, x = np.argwhere(self.stage.missing())[:2].T
        self.stage.provenance[y[0], x[0]] = 3
        self.stage.back[y[0], x[0]] = [0, 1, 2]
        self.stage.save()
        locked = np.zeros(self.size[::-1], np.uint8)
        locked[y[1], x[1]] = 255
        Image.fromarray(locked).save(self.lock)
        prepare(self.folder, self.request, self.lock)
        with self.assertRaisesRegex(ValueError, 'stale'):
            apply(self.folder, self.request, self.plate, self.result)
        report = apply(self.folder, self.request, self.plate, self.result, self.lock)
        fresh = Stage(self.result)
        self.assertEqual(report['remaining'], 1)
        self.assertTrue(fresh.missing()[y[1], x[1]])
        np.testing.assert_array_equal(fresh.back[y[0], x[0]], [0, 1, 2])

    def test_bad_plate_and_stale_source(self):
        prepare(self.folder, self.request)
        Image.new('RGBA', self.size).save(self.plate)
        with self.assertRaisesRegex(ValueError, 'opaque'):
            apply(self.folder, self.request, self.plate, self.result)
        self.stage.fill()
        self.stage.save()
        with self.assertRaisesRegex(ValueError, 'stale'):
            apply(self.folder, self.request, self.plate, self.result)
        self.assertFalse(self.result.exists())
