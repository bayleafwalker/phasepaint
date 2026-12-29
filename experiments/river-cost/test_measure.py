import struct
import unittest
from unittest.mock import patch

from measure import PIXELS, quality, schedule, verify_loops


class Protocol(unittest.TestCase):
    def test_schedule(self):
        ticks = struct.unpack('<144Q', schedule(144))
        self.assertEqual(list(range(144)), [ms*12//1000 for ms in ticks])
        for n in (0, 65537):
            with self.assertRaises(ValueError):
                schedule(n)

    def test_pixel_checks(self):
        black = bytes([0, 0, 0, 255])*PIXELS
        red = bytes([255, 0, 0, 255])*PIXELS
        self.assertEqual(0, quality(black, black, 1, True)['peak_error'])
        self.assertEqual(255, quality(black, red, 1, False)['peak_error'])
        with self.assertRaisesRegex(ValueError, 'lossless'):
            quality(black, red, 1, True)
        with self.assertRaisesRegex(ValueError, 'count'):
            quality(black, black[:-1], 1, False)
        with self.assertRaisesRegex(ValueError, 'opaque'):
            quality(black, bytes(len(black)), 1, False)

    @patch('measure.sp.check_output')
    def test_demux(self, read):
        read.return_value = b'abab'
        verify_loops([], b'ab')
        for bad in (b'abba', b'aba', b'ababa'):
            read.return_value = bad
            with self.assertRaisesRegex(ValueError, 'drifted'):
                verify_loops([], b'ab')


if __name__ == '__main__':
    unittest.main()
