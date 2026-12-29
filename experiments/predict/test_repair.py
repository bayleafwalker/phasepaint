import unittest

from repair import models, propose, repair


class PinRepair(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.networks = models()

    def test_pins_preserved_across_wrap(self):
        path = [None, [1,2], [5,2], [7,2], None]
        result = repair(path, False, self.networks)
        for candidate in result['candidates'].values():
            self.assertEqual(candidate[1:4], path[1:4])
        self.assertEqual(result['candidates']['interpolate'], [[3,2],[1,2],[5,2],[7,2],[5,2]])

    def test_periodic_arc(self):
        path = [[0,y] for y in [0,0,1,2,2,1,0,0,-1,-2,-2,-1]]
        masked = path.copy()
        masked[3:7] = [None]*4
        forecasts = propose([masked], True, self.networks)[0]
        self.assertLess(sum(abs(a[1]-b[1]) for a,b in zip(path,forecasts['harmonic'])),
                        sum(abs(a[1]-b[1]) for a,b in zip(path,forecasts['hold'])))

    def test_unobserved_and_long_gap(self):
        with self.assertRaisesRegex(ValueError, 'observed pin'):
            repair([None]*12, False, self.networks)
        with self.assertRaisesRegex(ValueError, '13 poses'):
            repair([[0,1]]+[None]*13, False, self.networks)
        result = repair([[3,4],None,None], False, self.networks)
        self.assertTrue(all(v is None for v in result['heldOutRMS'].values()))
        self.assertEqual(result['recommended'], 'interpolate')
