"""Read real groups through the Wasm player, including the last u64 tick."""
import random
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from costs import LIMIT, measure
from test_revision import generated


class DeliveryCost(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name)/'program.gz'
        self.file.write_bytes(generated(random.Random(12), True))

    def test_seek(self):
        report = measure(self.file, self.file, [2], 1, [LIMIT, 0])
        self.assertEqual(report['update']['bytes'], 0)
        row, = report['pages']
        self.assertEqual(row['windows'][1]['sample'], str(LIMIT))
        self.assertEqual(row['windows'][2], dict(sample='0', requests=0, bytes=0))
        self.assertEqual(row['viewed'], sum(w['bytes'] for w in row['windows']))
        self.assertLessEqual(row['viewed'], row['complete'])

    def test_bad_profile(self):
        for args in [dict(steps=[1,1]), dict(steps=[True]), dict(window=1.5),
                     dict(seeks=[LIMIT]), dict(seeks=[-1]), dict(seeks=[1.0])]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                measure(self.file, **args)

    def test_wrong_restore(self):
        old = self.file.with_name('old.gz')
        old.write_bytes(generated(random.Random(7), False))
        with patch('costs.restore', return_value=b'wrong'), self.assertRaisesRegex(ValueError,'Wrong revision'):
            measure(self.file, old, [2], 1, [])


if __name__ == '__main__':
    unittest.main()
