import base64
import gzip
import io
import json
import struct
import unittest
from zlib import crc32

import replay
import request
from test_lfb1 import FIXTURES, RED, example, pack


def package(meta, data):
    return (struct.pack("<4sIII", b"PP01", 48 + len(meta) + len(data), 2, 0)
            + struct.pack("<4sIII", b"META", 48, len(meta), crc32(meta))
            + struct.pack("<4sIII", b"DATA", 48 + len(meta), len(data), crc32(data))
            + meta + data)


class Requests(unittest.TestCase):
    def setUp(self):
        self.raw = (FIXTURES / "north-mole.qfp.gz").read_bytes()
        self.wire = package(b'{"clocks":["turn","swell"]}', self.raw)
        self.scene = request.decode(self.wire)

    def test_examples(self):
        for sample, crc, events in [(288, 0xcea074d0, ("passing-light",)),
                                    (300, 0xd8ec5b4f, ()),
                                    (2**64 - 1, 0x316d0225, ())]:
            record = self.scene.save(sample)
            self.assertEqual(len(record), 48)
            rgba, names = self.scene.evaluate(record)
            self.assertEqual((crc32(rgba), names), (crc, events))
        record = self.scene.save(0, holds={"swell": (0, 1), "turn": (4, 10)})
        self.assertEqual(self.scene.restore(record).holds, (("turn", (4, 10)), ("swell", (0, 1))))
        self.assertEqual(crc32(self.scene.evaluate(record)[0]), 0x5de9449d)
        self.assertEqual(self.scene.evaluate(record, hidden=["turn"])[1], ("passing-light",))
        self.assertRaises(ValueError, self.scene.evaluate, record, hidden=["typo"])
        self.assertRaises(ValueError, request.decode(self.raw).restore, record)

    def test_transport(self):
        raw = pack(example(layers=[(RED, 0, [[0, 2, 1720, 1723]])]))
        # Compact starts 0 and 3. Gaps plus one are 1 and 2.
        body = b"LFD1" + raw[4:-16]
        encoded = body + bytes(12) + bytes([1, 2, 2, 3])
        self.assertEqual(request.decode(encoded).program._data, raw)
        for tail in [b"", b"\x01\x02\x02", b"\x81\0\x02\x02\x03",
                     b"\x01\x04\x01\x01", b"\x01\x02\x03\x03",
                     b"\x01\x02\x01\x01\0", b"\x80\x80\x80\x01\x01\x01\x01"]:
            self.assertRaises(ValueError, request.decode, body + tail.rjust(16, b"\0"))

    def test_directory(self):
        for meta in [b'{"clocks":["x","x"]}', b'{"title":"","title":"x"}',
                     b'{"clocks":["ok",1]}', b'{"title":"\\ud800"}', b'{"other":1}',
                     b'{"title":"\\u007f"}', b'{"title":"\xff"}', b'[' * 5000]:
            self.assertRaises(ValueError, request.decode, package(meta, self.raw))
        for bad in [self.raw + gzip.compress(b""), self.raw[:-1], self.raw + b"\0",
                    self.wire + b"\0", package(b"{}", self.wire)]:
            self.assertRaises(ValueError, request.decode, bad)
        for index in range(48):
            bad = bytearray(self.wire)
            bad[index] ^= 1
            self.assertRaises(ValueError, request.decode, bytes(bad))

    def test_replay_checks_pixels_and_events(self):
        record = self.scene.save(288)
        frame, events = self.scene.evaluate(record)
        case = dict(request=record.hex(), hidden=[], events=events,
                    rgba=base64.b64encode(frame).decode())
        rows = [dict(version=1, profile="layered-pr01"),
                dict(edition=base64.b64encode(self.wire).decode()), case,
                dict(request=record[:-1].hex(), reject=True)]

        def run():
            stream = io.BytesIO(b"".join(json.dumps(row).encode() + b"\n" for row in rows))
            return replay.replay(stream)

        self.assertEqual(run(), (1, 1))
        case["events"] = []
        self.assertRaisesRegex(ValueError, "event mismatch", run)
        case["events"] = events
        case["rgba"] = base64.b64encode(bytes(len(frame))).decode()
        self.assertRaisesRegex(ValueError, "pixel mismatch", run)

    def test_bounds(self):
        for kwargs in [dict(sample=True), dict(sample=2**64), dict(size=(3441, 1)),
                       dict(crop=(95, 2, 2, 2)), dict(holds={"x": (1, 2)}),
                       dict(holds={"turn": (0, 0)}), dict(holds={"turn": (1, 2**32)})]:
            self.assertRaises(ValueError, self.scene.save, **kwargs)
        name = "q" * 48
        data = pack(example(clocks=[(5, 1, 0)] * 64))
        names = [name] + [f"k{i}" for i in range(63)]
        scene = request.decode(package(('{"clocks":["' + '","'.join(names) + '"]}').encode(), data))
        record = scene.save(holds={k: (0, 1) for k in names})
        self.assertEqual(len(record), 3632)
        self.assertEqual(len(scene.restore(record).holds), 64)
        self.assertRaises(ValueError, scene.restore, record + bytes(56))
