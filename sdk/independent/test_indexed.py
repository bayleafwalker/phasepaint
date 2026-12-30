import gzip
from pathlib import Path
import struct
import unittest
from zlib import crc32

import indexed
import request

ROOT = Path(__file__).resolve().parents[2]


def words(*values):
    return struct.pack(f"<{len(values)}I", *(v & indexed.MASK for v in values))


BASE = words(0xff102030) * indexed.AREA
EMPTY = words(0)*384
HEADER = b"QFP1" + words(1720,720,384,1,0)
TRACK = words(1,16,1,100,15,*range(0xff123400,0xff123410),*(i%16 for i in range(384)))
PROGRAM = HEADER + BASE + TRACK + EMPTY


class IndexedTests(unittest.TestCase):
    def test_seek(self):
        for relative, expected in [
            ("blood-native/packs/demo.qfp.gz", [0x729c9239,0xd893aa43,0xf2e3b777]),
            ("experiments/longform/demo.qfp.gz", [0x13229749,0xb2cc939c,0xc1b16e60]),
            ("experiments/living/lifeblood/packs/north-mole.qfp.gz",
             [0xb3b13279,0xc69b154c,0xfd271b93]),
        ]:
            e = request.decode((ROOT/relative).read_bytes())
            for sample,checksum in zip([0,617,2**64-1], expected):
                pixels,events = e.evaluate(e.save(sample))
                self.assertEqual(crc32(pixels),checksum)
                self.assertEqual(events,())

    def test_displacement(self):
        # The second write reads from the immutable, undisplaced plate.
        # The third is a zero shift, preserving the first write.
        field = b"LIFT"+words(3,3)+words(100)*384+words(-1)*384+EMPTY
        raw = PROGRAM+field+words(0,1,0,1,1,1,0,1,2)
        e = request.decode(gzip.compress(raw))
        record = e.save(1,crop=(0,0,2,1),size=(4,1))
        self.assertEqual(e.evaluate(record)[0],words(0xff123400,0xff123400,0xff102030,0xff102030))
        with self.assertRaises(ValueError):
            e.evaluate(record,hidden=("clock-0",))
        with self.assertRaises(ValueError):
            e.save(holds={"clock-0":(1,2)})

    def test_reverse_and_tint(self):
        raw = PROGRAM+b"CLKS"+words(5)+b"TINT"+words(1)+b"LF01"+words(144,384,383,0,384)
        p = request.decode(raw).program
        self.assertEqual(p.hz,144)
        self.assertEqual(p.draw(1,crop=(100,0,1,1)),words(0xff12340e))
        self.assertEqual(indexed.blend(0x800000ff,0xffff0000,128),0xff7f0080)

    def test_invalid_tail(self):
        for tail in [b"LF01"+words(144,384,384,0,384),b"CLKS"+words(0),b"TINT"+words(2),
                     b"LIFT"+words(1,1)+words(0)*383+words(-1,0,1,0),
                     b"LIFT"+words(1,1)+EMPTY+words(1719,2,0),
                     b"LIFT"+words(1,1)+EMPTY+words(0,1,1)]:
            with self.assertRaises(ValueError):
                request.decode(PROGRAM+tail)

    def test_transpose_and_rotate(self):
        packed = b"QFP2"+words(4,3,6,9,-2,3,4,0,1,4,4,2,3,4,5,0,385,*range(385),6,385,10,383)
        values = indexed.unpack(packed)
        self.assertEqual(list(values[:10]),[9,3,0,7,4,1,2,3,4,5])
        self.assertEqual(list(values[-385:]),[0,384,*range(1,384)])
