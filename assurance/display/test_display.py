import unittest
from summarize import summarize


class Feedback(unittest.TestCase):
    def setUp(self):
        self.rows=[dict(ready=i,requested=0,received=i+5,sequence=0,start=i,drawn=i+1,sent=i+2,shown=i+3,output='screen',refresh=0,flags=0)
                   for i in range(0,200,10)]
    def test_partial(self):
        self.rows[13].pop('shown')
        self.rows[13]['discarded']=True
        data=summarize(self.rows,'screen')
        self.assertEqual((data['presented'],data['discarded']),(7,1))
    def test_damage(self):
        for key,bad in [('shown',0),('drawn',-1),('output','other'),('refresh',-1),('flags',-1)]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                summarize([dict(r,**{key:bad}) for r in self.rows],'screen')
        with self.assertRaises(ValueError):
            summarize([dict(r,discarded=True) for r in self.rows],'screen')

    def test_edge_discards(self):
        for r in self.rows[:-2]:
            del r['shown']
            r['discarded']=True
        data=summarize(self.rows,'screen')
        self.assertEqual(data['discarded'],6)
        self.assertLess(data['windowPresentedPerSecond'],data['feedbackPerSecond']/2)
        for r in self.rows[-2:]:
            del r['shown']
            r['discarded']=True
        with self.assertRaisesRegex(ValueError,'No usable'):
            summarize(self.rows,'screen')

    def test_in_flight(self):
        for r in self.rows:
            r['shown'] += 15
            r['received'] += 15
        self.assertEqual(summarize(self.rows,'screen')['presented'],8)
        self.rows[-1]['shown']=self.rows[-2]['shown']
        with self.assertRaises(ValueError):
            summarize(self.rows,'screen')

class Wire(unittest.TestCase):
    def test_interleaved_feedback(self):
        import socket
        from probe import Display, words
        d=Display.__new__(Display)
        d.socket,server=socket.socketpair()
        with d.socket,server:
            d.registry=2
            d.outputs={8:'output'}
            first,second={},{}
            d.pending={9:first,11:second}
            def send(obj,op,*data):
                server.sendall(words(obj, ((8+4*len(data))<<16)|op,*data))
            send(9,0,8)
            send(11,2)
            send(10,0,123)
            send(9,1,0,1,2,3,4,5,6)
            d.wait(10)
            self.assertTrue(second['discarded'])
            self.assertGreater(second['received'],0)
            self.assertEqual(first,{'output':'output'})
            d.wait(9)
            self.assertEqual(first['shown'],1000000002)
            self.assertEqual(first['sequence'],(4<<32)+5)
            self.assertEqual(d.pending,{})
            server.close()
            with self.assertRaisesRegex(RuntimeError,'Short'):
                d.wait(12)
