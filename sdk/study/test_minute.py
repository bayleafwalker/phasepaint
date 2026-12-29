import unittest
from review import summarize
from score_minute import scores


class Minute(unittest.TestCase):
    def test_alignment(self):
        s='n:1 Y:0.91 U:1 V:1 All:0.95 (13.01)\nn:2 Y:1 U:1 V:1 All:1.00 (inf)'
        x='n:    1  XPSNR y: 29.0  XPSNR u: inf  XPSNR v: 51.2\nn:    2  XPSNR y: inf  XPSNR u: inf  XPSNR v: inf'
        self.assertEqual(scores(s,x,2)['worst_ssim_frame'],0)
        for a,b in [(s,x.splitlines()[0]),(s.replace('n:2','n:1'),x),(s,x.replace('29.0','nan')),
                    (s,x.replace('    2','    3')),(s.replace('0.95','1.5'),x)]:
            with self.assertRaises(ValueError):scores(a,b,2)

    def test_ballot(self):
        key=dict(run='case',answers=[dict(index=0,original=1,painting='A',case=['Edge'],
                                        candidate='B',source_hash='x',candidate_hash='y')])
        vote=dict(index=0,seen=60,ms=2000,width=480,dpr=1)
        def ballot(**kwargs):return dict(run='case',answers=[dict(vote,**kwargs)])
        for label,meaning in [('0','candidate'),('1','original'),('same','same'),('tie','tie')]:
            self.assertEqual(summarize(key,ballot(choice=label))[0]['choice'],meaning)
        for invalid in [dict(run='case',answers=[]),dict(run='other'),ballot(choice='0',seen=1),
                        ballot(choice='bad'),ballot(choice='1',index=1)]:
            with self.assertRaises(ValueError):summarize(key,invalid)

    def test_delivery(self):
        from report_minute import delivery
        from minute import N
        def visit(amounts, motion):
            return dict(browser='159',samples=[dict(s=s,bytes=n,motion=motion)
                         for s,n in zip([5,15,30,60],amounts)])
        painting=visit([600]*4,300)
        video=visit([500,800,4000,8000],100)
        comparison=delivery(painting,video,[2]*N)
        self.assertEqual(comparison['first_packet_over_print_frame'],300)
        self.assertEqual(comparison['first_motion_delta_ms'],-200)
        checkpoints=comparison['checkpoints']
        self.assertEqual(checkpoints[0]['packet_bytes'],600)
        self.assertEqual(checkpoints[0]['body_delta_bytes'],-100)
        self.assertEqual(checkpoints[1]['body_delta_bytes'],200)
        self.assertEqual(checkpoints[-1]['packet_bytes'],7200)
        self.assertIsNone(delivery(visit([7200]*4,100),None,[2]*N)['first_packet_over_print_frame'])
        self.assertIsNone(delivery(painting,None,[2]*N)['checkpoints'][0]['body_delta_bytes'])
        for bad in [[1]*(N-1),[0]*N,[-1]*N]:
            with self.assertRaises(ValueError):delivery(painting,video,bad)
        with self.assertRaises(ValueError):delivery(painting,dict(video,browser='99'),[2]*N)

    def test_visit(self):
        from report_minute import visit
        import tempfile,json
        from pathlib import Path
        samples=[dict(s=s,bytes=s,requests=3,width=3840,first=22,motion=44,now=s*1000,
                      seconds=s-.2,callbacks=s,dropped=2,decoded=s*60) for s in (5,15,30,60)]
        with tempfile.TemporaryDirectory() as d:
            file=Path(d)/'visit.json'
            def write(rows):
                file.write_text(json.dumps(dict(samples=rows,sha256='id',poster='poster',browser='159',file='test.mp4')))
            write(samples)
            self.assertEqual(visit(file,'id','poster','test.mp4')['samples'],samples)
            with self.assertRaises(ValueError):visit(file,'id','poster','other.mp4')
            for update in [dict(first=50),dict(callbacks=4),dict(now=12),dict(seconds=2),
                           dict(requests=2),dict(dropped=1000),dict(bytes=-1),dict(motion=float('nan'))]:
                write([samples[0],dict(samples[1],**update),*samples[2:]])
                with self.assertRaises(ValueError):visit(file,'id','poster','test.mp4')
