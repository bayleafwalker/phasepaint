import unittest

import bounds
import request
from test_lfb1 import FIXTURES
from test_panorama import encode
from test_indexed import PROGRAM, EMPTY, words


class BoundsTests(unittest.TestCase):
    def test_layer_costs(self):
        e = request.decode((FIXTURES / "north-mole.qfp.gz").read_bytes())
        q = e.save(2**64-1, holds={e.clocks[0]: (2, 6)})
        self.assertEqual(bounds.work(e, q), dict(scope="scene", outputBytes=18432,
                         maxSpans=259, maxSourceWrites=14615, maxWakeEdges=130, maxWakeSpans=704))
        small = e.restore(bounds.fit(e, q, outputBytes=4))
        self.assertEqual(small.size, (1, 1))
        self.assertEqual(small.holds, e.restore(q).holds)
        self.assertEqual(small.sample, 2**64-1)
        for limits in [dict(outputBytes=3), dict(maxSpans=258), dict(writes=100), dict(outputBytes=True)]:
            with self.assertRaises(ValueError):
                bounds.fit(e, q, **limits)

    def test_indexed(self):
        e = request.decode(PROGRAM+b"LIFT"+words(2, 1)+EMPTY*2+words(0, 3, 0))
        self.assertEqual(bounds.work(e, e.save(size=(1, 1))), dict(scope="scene", outputBytes=4,
                         maxSpans=1, maxSourceWrites=2476804, maxWakeEdges=1536, maxWakeSpans=11551))

    def test_crossing(self):
        e = request.decode(encode(["Moving",128,128,24,[["move",17]],[[1,1,0,0,255,-1,0]],
            [[0,0,[64,0,0,0],[[0,0,0,0,64,64]]*65]],None,[]]))
        q = e.save(crop=(0,0,64,64),size=(3440,1440))
        self.assertEqual(bounds.work(e,q,playback=False)["writes"],3440*1440)
        with self.assertRaises(ValueError):
            bounds.work(e,q)
        self.assertEqual(e.restore(bounds.fit(e,q)).size,(3225,1350))
        held = e.save(crop=(0,0,64,64),size=(3440,1440),holds={"move":(0,1)})
        self.assertEqual(bounds.fit(e,held),held)

    def test_mirror(self):
        e = request.decode(encode(["Mirror",8,8,24,[["v",5],["wave",3]],[[1,1,0,0,255,-1,0]],
            [[0,2,[-2,-1,3,2],[[0,2,0,0,2,1,2,3]]]], [4,1,2,1], []]))
        for y in range(8):
            for h in range(1,9-y):
                for size in [(9,2),(4,7),(3,13)]:
                    q = dict(crop=(0,y,8,h),size=size)
                    cap = bounds.work(e,e.save(**q))
                    for t in range(15):
                        one = bounds.work(e,e.save(t,**q),playback=False)
                        self.assertLessEqual(one["writes"],cap["writes"])
                        self.assertLessEqual(one["edges"],cap["edges"])
