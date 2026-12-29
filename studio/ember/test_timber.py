"""The foreground split owns every pixel in its silhouette."""
import unittest
import numpy as np
from timber import carve

class Crossings(unittest.TestCase):
    def test_hot_grain_cannot_bleed_between_logs(self):
        shape=(2160,3840)
        base=np.full(shape,42,dtype='f')
        def draw(visible):
            plate=np.zeros(shape,dtype='u1')
            ids=np.zeros_like(plate)
            return carve(plate,base,24,visible=visible,owners=ids),ids
        back,_=draw((1,2))
        front,ids=draw((3,))
        both,owners=draw((1,2,3))
        mask=ids==3
        self.assertGreater(np.count_nonzero(mask&(back>=24)&(front<24)),500)
        self.assertTrue(np.all(owners[mask]==3))
        np.testing.assert_array_equal(both[mask],front[mask])
        np.testing.assert_array_equal(both[~mask],back[~mask])
