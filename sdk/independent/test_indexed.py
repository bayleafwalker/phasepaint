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
    def test_projected_grid(self):
        # Compare with an unconditional full plate at the same instant.
        # Alternate crops so a plan cannot accidentally reuse the last camera.
        for relative in ("blood-native/packs/demo.qfp.gz","experiments/longform/demo.qfp.gz"):
            p = request.decode((ROOT/relative).read_bytes()).program
            for sample in (0, 617, 2**64-1):
                full = p.draw(sample)
                for x,y,w,h,cols,rows in [(0,0,1720,720,137,55),(85,31,657,356,80,81),
                                          (1710,715,10,5,10,5),(0,0,1720,720,1,1)]:
                    expected = bytearray()
                    for row in range(rows):
                        sy = y+(2*row+1)*h//(2*rows)
                        for col in range(cols):
                            sx = x+(2*col+1)*w//(2*cols)
                            at = 4*(sy*1720+sx)
                            expected.extend(full[at:at+4])
                    self.assertEqual(p.draw(sample,crop=(x,y,w,h),size=(cols,rows)),expected)
                    self.assertEqual(len(p._projection[1]),cols*rows)

    def test_projected_composition(self):
        # Overlapping tracks tint the original ground. A shifted output
        # can read a source outside the crop. Two sprites overlap it.
        track = words(1,16,1,100,0,*([0x800000ff]*16))+EMPTY
        sprite = words(2,1,0x80808080,0xff111111)
        commands = words(2,0,-1,0,255,0,0,0,111)*384
        field = b"LIFT"+words(2,3)+words(100)*384+EMPTY+words(0,1,0,0,1,1,0,1,0)
        data = (b"QFP1"+words(1720,720,384,2,1)+BASE+TRACK+track+sprite+commands+
                b"TINT"+words(0,1)+field)
        p = request.decode(data).program
        full = p.draw(0)
        self.assertEqual(p.draw(0,crop=(0,0,2,1)),full[:8])
        self.assertEqual(p.draw(0,crop=(0,0,1,1)),full[:4])
        self.assertEqual(p.draw(0,crop=(100,0,1,1)),full[400:404])
        self.assertEqual(len(p._projection[1]),1)
        # Sparse track compilation and an in-place sample change.
        for sample in [0,1,384]:
            expected = p._full(sample,(0,0,120,1),(120,1))
            self.assertEqual(p.draw(sample,crop=(0,0,120,1)),expected)

    def test_projection_limits(self):
        p = request.decode(PROGRAM).program
        for crop,size in [((0,0,257,256),(257,256)),((0,0,512,256),(257,512))]:
            self.assertEqual(p.draw(1,crop=crop,size=size),p._full(1,crop,size))
            self.assertIsNone(p._projection)
        crop = (0,0,256,256)
        self.assertEqual(p.draw(1,crop=crop),p._full(1,crop,(256,256)))
        self.assertEqual(len(p._projection[1]),65536)
        plan = p._projection
        self.assertEqual(p.draw(2,crop=crop),p._full(2,crop,(256,256)))
        self.assertIs(p._projection, plan)
        p.draw(2,crop=(0,0,1,1))
        self.assertIsNot(p._projection, plan)

    def test_camera_eviction_and_reuse(self):
        p = request.decode(PROGRAM).program
        def draw(x):
            crop = (x,0,101,4)
            self.assertEqual(p.draw(x,crop=crop),p._full(x,crop,crop[2:]))
            return p._projection
        plans = [draw(x) for x in range(4)]
        self.assertIs(draw(0),plans[0])
        draw(4)
        self.assertIs(draw(0),plans[0])
        self.assertIsNot(draw(1),plans[1])
        self.assertEqual(len(p._plans),4)
        # Each of these plans fits alone, but the pair exceeds the word cap.
        p = request.decode(PROGRAM).program
        for x in (0,1,0):
            p.draw(0,crop=(x,0,256,256))
            self.assertEqual(len(p._plans),1)
            self.assertLessEqual(p._plan_words,indexed.PLAN_WORDS)
            self.assertEqual(p._plan_words,sum(len(a) for a in p._projection[1:] if a is not None))

    def test_mixed_magnification(self):
        p = request.decode(PROGRAM).program
        for crop in [(0,0,1,1),(98,0,7,3),(0,0,137,55),(1717,718,3,2)]:
            for size in [(13,3),(3,13),(137,1),(1,137),(279,113)]:
                with self.subTest(crop=crop,size=size):
                    expected = p._full(617,crop,size)
                    self.assertEqual(p.draw(617,crop=crop,size=size),expected)
                    self.assertEqual(p._projection[0],crop+(min(size[0],crop[2]),min(size[1],crop[3])))
        p.draw(0,crop=(98,0,7,3),size=(190,70))
        plan = p._projection
        p.draw(1,crop=(98,0,7,3),size=(3440,1440))
        self.assertIs(p._projection,plan)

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
