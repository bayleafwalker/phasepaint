"""No lookahead in the default recommendation, even when it would win."""
import gzip
from pathlib import Path
import struct
import tempfile
import unittest

from costs import measure
from navigation import choose


def pair(step,body,requests,guided=1):
    return dict(step=step,cacheBytes=128,free=dict(bytes=body,requests=requests),
                guided=dict(bytes=guided,requests=1))


class Pricing(unittest.TestCase):
    def setUp(self):
        self.paths=dict(walk=dict(pairs=[pair(1,11,5,50),pair(4,20,1),pair(12,1,1)]),
                        jump=dict(pairs=[pair(1,14,4,50),pair(4,19,1),
                                         dict(step=12,cacheBytes=128,minimum=256)]))

    def test_unannounced_branch(self):
        # The next visit is the only difference. At sample 3 a guide
        # can retain 1 or 2. A free viewer has the same LRU prefix.
        words=[0x3142464c,5,1,12,1,1,0,0xff000000,5,1,0,0xffffffff,0,5]
        words.extend(20+2*i for i in range(6))
        for i in range(5):
            words.extend([i,i+1])
        with tempfile.TemporaryDirectory() as work:
            source=Path(work)/'demo.qfp.gz'
            source.write_bytes(gzip.compress(struct.pack('<30I',*words)))
            def visit(last,guided=False):
                route=[dict(sample=t) for t in (1,2,3,last)]
                report=measure(source,None,[1],1,[],[104],route,guided)
                return report['pages'][0]['routes'][0]['stops']
            old,recent=visit(1),visit(2)
            self.assertEqual(old[:3],recent[:3])
            self.assertGreater(old[3]['repeated'],0)
            self.assertEqual(recent[3]['repeated'],0)
            self.assertEqual(visit(1,True)[3]['repeated'],0)

    def test_select(self):
        self.assertEqual(choose(self.paths,128)['step'],1)
        self.assertEqual(choose(self.paths,128,policy='guided')['step'],4)
        self.assertEqual(choose(self.paths,128,extra=3)['step'],4)
        self.assertEqual(choose(self.paths,128,extra=3)['estimatedBytes'],45)
        for kwargs in [dict(extra=-1),dict(policy='unknown'),dict(extra=True)]:
            with self.assertRaises(ValueError):
                choose(self.paths,128,**kwargs)
        with self.assertRaisesRegex(ValueError,'No layout'):
            choose(self.paths,129)
