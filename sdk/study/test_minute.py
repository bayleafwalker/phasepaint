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
