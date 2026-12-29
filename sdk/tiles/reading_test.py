"""Dense coverage oracle for the direct span reducer, including empty poses."""
from array import array
import unittest
from reading import reduce_plate


class Reading(unittest.TestCase):
    def test_pixel_centres(self):
        w = array("I", [0x3142464c,1280,720,60,1,1,0,0xff000000,17,5,3])
        poses = [[], [(0,1),(2,3),(3,7),(8,1280)], [(1279,1280)], [(0,1280)]]
        w.extend([0xffaaaaff,0,len(poses)])
        table = len(w)
        w.extend([0]*(len(poses)+1))
        for i,spans in enumerate(poses):
            w[table+i]=len(w)
            for y in range(720):
                for a,b in spans:
                    w.extend([1720*y+a,1720*y+b])
        w[table+len(poses)]=len(w)
        for scale in [2,4,8,16]:
            small=memoryview(reduce_plate(w.tobytes(),scale)).cast("I")
            self.assertEqual(list(small[3:table]), list(w[3:table]))
            for i,spans in enumerate(poses):
                dense=bytearray(1280)
                for a,b in spans:
                    dense[a:b]=bytes([1])*(b-a)
                expected=dense[scale//2::scale]*(720//scale)
                actual=bytearray(len(expected))
                for j in range(small[table+i],small[table+i+1],2):
                    y,x=divmod(small[j],1720)
                    start=y*(1280//scale)+x
                    size=small[j+1]-small[j]
                    actual[start:start+size]=bytes([1])*size
                self.assertEqual(expected,actual)
        with self.assertRaises(ValueError):
            reduce_plate(w.tobytes(),3)
        with self.assertRaises(ValueError):
            reduce_plate(w.tobytes()+bytes(4))


if __name__=="__main__":
    unittest.main()
