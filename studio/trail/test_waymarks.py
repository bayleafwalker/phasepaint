"""Artist review witnesses. Run with unittest discover -s studio/trail."""
import unittest
import numpy as np
from lanterns import _frame, _walk
from waymarks import LIGHTS, exposed


class TrailTest(unittest.TestCase):
    def test_no_glints_on_stone(self):
        for x,y,s in LIGHTS:
            rows=y-s*np.array([0,72,187,247,304])
            widths=np.array([68,24,54,86,22])
            for side in (-1,1):
                edge=x+side*(widths*s+4)
                self.assertFalse(exposed(rows,edge-side*.05).any())
                self.assertTrue(exposed(rows,edge+side*.05).all())
            self.assertTrue(exposed(np.array([y+1]),np.array([x]))[0])

    def test_contact_beyond_the_pool(self):
        # The red traveller is already past the wet ground threshold.
        x,y,h,*_=_walk(4,0)
        self.assertLess(y,965)
        ink,row,left,right=_frame(4).T
        heel=(row>=round(y)+1)&(row<=round(y)+5)&(left>x-h*.5)&(right<x+h*.5)
        self.assertGreater(np.sum((right-left)[heel&(ink==17)]),4)

    def test_walker_is_whole_on_entry(self):
        x,y,h,*_=_walk(3400/60,1)
        _,row,left,right=_frame(3400/60).T
        near=(left>x-.45*h)&(right<x+.45*h)
        self.assertGreater(np.ptp(row[near]),h*.88)
