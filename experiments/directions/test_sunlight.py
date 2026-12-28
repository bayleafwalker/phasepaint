import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import numpy as np
from sunlight import W,H,T,U,V,project,compile_map
from waves import waves


class SurfaceTests(unittest.TestCase):
    def test_poles(self):
        keys,amp,_=project(np.stack((U,V,-U,-V)),64,16)
        np.testing.assert_array_equal(keys%64,[0,48,32,16])
        np.testing.assert_allclose(amp,1)
        with self.assertRaises(ValueError):
            project(np.zeros((1,3)),64,16)
        with self.assertRaises(ValueError):
            project(U,17,16)
        with self.assertRaises(ValueError):
            waves(0)

    @unittest.skipUnless(os.environ.get('PLAYER'),'requires native player')
    def test_native(self):
        normals=np.broadcast_to(np.stack((U,V,-U,-V))[np.arange(W)%4],(H,W,3))
        with tempfile.TemporaryDirectory() as d:
            Path(d,'demo.qfp.gz').write_bytes(compile_map(normals))
            for t in (0,1,96,192,288,383,10**12):
                data=subprocess.check_output([os.environ['PLAYER'],'--seek','demo',str(t)],
                                              env={**os.environ,'PP_PACK_DIR':d})
                expected=np.rint(255*15.5/16*np.maximum(0,np.cos(2*np.pi*(t%T)/T-np.arange(4)*np.pi/2)))
                out=np.frombuffer(data,np.uint8).reshape(-1,4,4)
                self.assertTrue(np.all(out[:,:,:3]==expected[:,None]))
                self.assertTrue(np.all(out[:,:,3]==255))
