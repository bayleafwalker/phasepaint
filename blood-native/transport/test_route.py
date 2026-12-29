"""One edge moves behind an occluder. Its raw and visible costs must differ."""
import gzip
from pathlib import Path
import struct
import tempfile
import unittest

from costs import LIMIT, measure
from lfd import convert


def example(extent):
    # Three poses, the same stroke in each. The second layer masks x=2.
    words = [0x3142464c,4,1,1,1,2,0,0xff000000,3,1,0,
             0xff0000ff,0,3,18,20,22,24,0,extent,0,extent,0,extent,
             0xff00ff00,64,1,29,31,2,3]
    return convert(gzip.compress(struct.pack('<31I',*words),mtime=0),'pack')


class Tour(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.old = Path(folder.name)/'base.gz'
        self.new = Path(folder.name)/'target.gz'
        self.old.write_bytes(example(1))
        self.new.write_bytes(example(3))

    def test_return(self):
        route = [dict(sample='0',visible=False),dict(sample=1,rect=[2,0,2,1]),
                 dict(sample=2,rect=[1,0,2,1]),dict(sample=1,visible=False),
                 dict(sample=1,rect=[1,0,2,1]),dict(sample=str(LIMIT))]
        result = measure(self.new,self.old,[1],1,[],[116],route=route)
        row, = result['pages']
        tour, = row['routes']
        a,b,c,d,e,f = tour['stops']
        for hidden in [a,d]:
            self.assertEqual(hidden['bytes'],0)
            self.assertEqual(hidden['decoded'],0)
            self.assertEqual(hidden['requests'],0)
            self.assertEqual(hidden['upload'],0)
        self.assertEqual(b['requests'],3)  # manifest, index/pose 0 and pose 1
        self.assertEqual(b['decoded'],116)
        self.assertEqual(b['changedSpans'],2)
        self.assertEqual(b['drawSpans'],2)
        self.assertEqual(b['sourceWrites'],8)  # clear + moving ink + occluder
        self.assertEqual(b['editPixels'],1)
        self.assertEqual(b['visibleEditPixels'],0)
        self.assertEqual(c['visibleEditPixels'],1)
        self.assertEqual(c['upload'],8)
        self.assertEqual(c['decoded'],8)
        self.assertEqual(e['repeated'],e['bytes'])
        self.assertGreater(e['repeated'],0)
        self.assertEqual(e['repeatDecoded'],8)
        self.assertEqual(e['upload'],0)
        self.assertEqual(f['sample'],str(LIMIT))
        self.assertEqual(tour['totals']['bytes'],sum(x['bytes'] for x in tour['stops']))
        self.assertEqual(tour['totals']['evictions'],2)
        self.assertEqual(tour['totals']['assembled'],3*116)
        self.assertEqual(tour['peak'],116)

    def test_all_hidden(self):
        row, = measure(self.new,None,[1],1,[],[1],route=[dict(sample=0,visible=False)])['pages']
        tour, = row['routes']
        self.assertNotIn('minimum',tour)
        self.assertEqual(tour['peak'],0)
        self.assertFalse(any(tour['totals'].values()))

    def test_repeat_without_eviction(self):
        row, = measure(self.new,self.new,[1],1,[],route=[dict(sample=2)]*2)['pages']
        tour, = row['routes']
        first, second = tour['stops']
        self.assertEqual(tour['totals']['assembled'],116)
        self.assertEqual(tour['totals']['changedSpans'],0)
        self.assertEqual(first['upload'],16)
        for key in ['upload','requests','bytes','decoded','assembled','visibleEditPixels']:
            self.assertEqual(second[key],0)

    def test_different_rate(self):
        words = bytearray(gzip.decompress(self.old.read_bytes()))
        words[12] = 2
        self.old.write_bytes(gzip.compress(words))
        with self.assertRaisesRegex(ValueError,'matching dimensions and rate'):
            measure(self.new,self.old,[1],1,[],route=[dict(sample=1)])

    def test_over_budget(self):
        row, = measure(self.new,None,[1],1,[],[100,112],route=[dict(sample=1)])['pages']
        self.assertEqual([x['minimum'] for x in row['routes']],[108,116])
        self.assertNotIn('editPixels',row['routes'][0]['totals'])

    def test_flow_and_hints(self):
        stops=[dict(sample=t) for t in (0,1,2,1)]
        def replay(**opts):
            return measure(self.new,self.old,[1],1,[],[116],route=stops,**opts)['pages'][0]['routes'][0]
        direct=replay()
        guided=replay(flow=[71,100],lookahead=True)
        self.assertTrue(guided['lookahead'])
        self.assertEqual(guided['flow'],[71,100])
        self.assertEqual(guided['totals'],direct['totals'])
        self.assertEqual(guided['stops'][1]['phases'],[[1,3]])
        for flow in [[1],[0,101],[True,1],[2**32,0]]:
            with self.assertRaises(ValueError):
                replay(flow=flow)
        with self.assertRaises(ValueError):
            measure(self.new,route=[dict(sample=LIMIT)],flow=[71,100])
        with self.assertRaises(ValueError):
            measure(self.new,lookahead=True)

    def test_reject(self):
        for route in [[],[{}],[dict(sample=-1)],[dict(sample=True)],[dict(sample='01')],
                      [dict(sample=1,rect=[3,0,2,1])],[dict(sample=1,visible=0)],
                      [dict(sample=1,viz=False)],[dict(sample=1)]*129]:
            with self.subTest(route=route),self.assertRaises(ValueError):
                measure(self.new,None,[1],1,[],[],route=route)


if __name__ == '__main__':
    unittest.main()
