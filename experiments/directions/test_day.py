import unittest
import numpy as np
from phasegrid import quantize
from daylight import arrive
from relief import light_at
from sunlight import project


class Day(unittest.TestCase):
    def test_arrival(self):
        f=np.zeros((7,5,3))
        for i in range(5):
            f[i+1:,i,:]=130
        np.testing.assert_array_equal(arrive(f,np.zeros(5,int)),np.arange(5))

    def test_shadow(self):
        z=np.zeros((4,32))
        z[:,12]=6
        rgb=np.full((*z.shape,3),170)
        dawn=light_at(z,rgb,441)
        dusk=light_at(z,rgb,999)
        self.assertGreater(dawn[0,7,0],dawn[0,15,0])
        self.assertGreater(dusk[0,15,0],dusk[0,7,0])
        np.testing.assert_array_equal(light_at(z,rgb,720)[0,7],light_at(z,rgb,720)[0,15])
        np.testing.assert_array_equal(light_at(z,rgb,0),light_at(z,rgb,1440))
        self.assertRaises(ValueError,light_at,z,rgb[:-1],720)

    def test_ordered(self):
        phase=np.full((4,4),-.25)
        grid=quantize(phase,16,True)
        self.assertEqual((grid==15).sum(),4)
        np.testing.assert_array_equal(grid,quantize(phase+16,16,True))
        self.assertEqual(quantize(phase,16).sum(),0)
        # A constant quarter-bin phase lands between two positions. Ordered
        # dithering balances the choices across one Bayer tile and removes the
        # average phase bias that nearest rounding leaves behind.
        error=lambda q: np.angle(np.exp(2j*np.pi*(q-phase)/16))
        rounded_bias=abs(float(np.mean(error(quantize(phase,16)))))
        dithered_bias=abs(float(np.mean(error(grid))))
        self.assertGreater(rounded_bias,.09)
        self.assertLess(dithered_bias,1e-12)
        n=np.broadcast_to(np.array([1.,.08,.04]),(4,4,3))
        self.assertGreater(np.unique(project(n,16,1,True)[0]).size,1)
        self.assertRaises(ValueError,quantize,phase.ravel(),16,True)
