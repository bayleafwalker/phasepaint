import gzip
import json
import unittest

import request
from test_request import package


def encode(scene):
    return b"PN01" + json.dumps(scene).encode()


class PanoramaTests(unittest.TestCase):
    def setUp(self):
        self.scene = ['1.2e3 "test"', 8, 8, 24, [["boat", 4], ["water", 3]],
                      [[0xff0000, 0xff0000, 0, 0, 255, -1, 0]],
                      [[0, 0, [0, 0, 4, 0], [[0, 0, 0, 1, 1, 2]]]],
                      [4, 1, 0, 1], []]

    def test_reflection_and_binding(self):
        meta = {"title": self.scene[0], "clocks": ["boat", "water"]}
        raw = gzip.compress(encode(self.scene))
        e = request.decode(package(json.dumps(meta).encode(), raw))
        q = e.save(2**64-1, crop=(4, 6, 1, 1), holds={"boat": (2, 4)})
        self.assertEqual(e.evaluate(q), (bytes.fromhex("ff0000ff"), ()))
        self.assertEqual(e.evaluate(e.save(0, crop=(4, 6, 1, 1)))[0], bytes.fromhex("000000ff"))
        self.assertEqual(e.restore(q).holds, (("boat", (2, 4)),))
        for key, value in [("title", "other"), ("clocks", ["water", "boat"])]:
            with self.assertRaises(ValueError):
                request.decode(package(json.dumps({**meta, key: value}).encode(), raw))

    def test_excess_work(self):
        e = request.decode(encode(self.scene))
        record = e.save(size=(3440, 1440))
        for shape, count in [([0, 0, 0, 0, 8, 8], 65),
                             ([0, 2] + [0, 0, 1, 8]*32, 132)]:
            self.scene[6][0][3] = [shape]*count
            p = request.decode(encode(self.scene))
            with self.assertRaisesRegex(ValueError, "excess PN01 work"):
                p.evaluate(p.save(size=(3440, 1440)))
            with self.assertRaisesRegex(ValueError, "wrong edition"):
                p.restore(record)

    def test_invalid_scene(self):
        for slot, value in [(1, True), (2, 8.0), (3, 0), (4, [["a", 0]]),
                            (5, [[0,0,0,0,1,-1,10000001]]), (6, [[0,0,[1],[]]]),
                            (7, [4,0,9,1]), (8, [[0,0,[0,0],[[0,2,1,1,1,1]]]])]:
            damaged = self.scene.copy()
            damaged[slot] = value
            with self.assertRaises(ValueError):
                request.decode(encode(damaged))
