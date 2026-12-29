import gzip
import json
from pathlib import Path
import struct
import unittest

from lfd import convert, inflate, transform
from serving import LIVING, MODES, ORDER, model, summarize


class Delivery(unittest.TestCase):
    def test_crossover(self):
        slow = model(125000, 10)
        self.assertEqual(slow['crossoverMbps'], 100)
        self.assertEqual(slow['savedMs'], {1:990,10:90,100:0,1000:-9})
        self.assertIsNone(model(1, -1)['crossoverMbps'])
        with self.assertRaises(ValueError):
            model(-1, 0)

    def test_pairing(self):
        # The paired difference is 1 ms, unlike the difference of medians.
        a = [1, 2, 20]*4
        b = [2, 22, 21]*4
        scene = {m:dict(bytes=1024, native=[[t,0,1] for t in values],
                        browser=[[1,0,t,.1] for t in values])
                 for m,values in zip(MODES,[a,b,b])}
        summarize(scene)
        for runtime in ['browser','native']:
            self.assertEqual(scene['packed']['model'][runtime]['extraMs'], 1)
        scene['packed']['native'].pop()
        with self.assertRaisesRegex(ValueError,'Missing trials'):
            summarize(scene)

    def test_small(self):
        for file in [LIVING/'ferry/last-ferry.qfp.gz', *sorted((LIVING/'lifeblood/programs').glob('*.qfp.gz'))]:
            src = file.read_bytes()
            small = convert(src, 'small')
            self.assertLessEqual(len(small), len(convert(src, 'best')))
            decoded = inflate(small)
            if decoded[:4] == b'LFD1':
                decoded = transform(decoded, decode=True)
            self.assertEqual(decoded, inflate(src))
            with self.assertRaises(ValueError):
                convert(gzip.compress(decoded[:-4]), 'small')

    def test_small_preserves_tie(self):
        # A static layer with no spans changes only the magic.
        raw = struct.pack('<4s12I', b'LFB1', 1,1,1,0,1,0,0xff000000,0xff000000,64,1,13,13)
        src = gzip.compress(raw, compresslevel=9, mtime=0)
        self.assertEqual(convert(src, 'small'), src)

    def test_evidence(self):
        evidence = json.loads(Path(__file__).with_name('serving.json').read_text())
        self.assertEqual(evidence['order'], [list(o) for o in ORDER])
        self.assertEqual(set(evidence['scenes']), {'reed','mole','ferry','compact','braid'})
        for scene in evidence['scenes'].values():
            before = json.dumps(scene,sort_keys=True)
            summarize(scene)
            self.assertEqual(json.dumps(scene,sort_keys=True),before)
            self.assertLessEqual(scene['small']['bytes'],scene['packed']['bytes'])


if __name__ == '__main__':
    unittest.main()
