"""Audit actual regional reads against an extracted preservation corpus."""
import io
import json
from pathlib import Path
import sys
import unittest

from regions import reconstruct


class Trace(io.BytesIO):
    def __init__(self, data):
        super().__init__(data)
        self.calls = []

    def read(self, n=-1):
        self.calls.append([self.tell(), n])
        return super().read(n)


def merged(reads):
    result = []
    for at, count in sorted(reads):
        if result and result[-1][1] == at:
            result[-1][1] += count
        else:
            result.append([at, at+count])
    return result


class Reads(unittest.TestCase):
    def test_reads(self):
        data = (root/'regional.pi').read_bytes()
        for case in json.loads((root/'regions.json').read_bytes())['cases']:
            with self.subTest(case=case['name']):
                reads = case['reads']
                total = sum(n for _, n in reads)
                source = Trace(data)
                reconstruct(source, case['crop'], total)
                self.assertEqual(merged(source.calls), merged(reads))
                if total < len(data):
                    self.assertNotEqual(merged([[0, len(data)]]), merged(reads))
                source = Trace(data)
                with self.assertRaises(ValueError):
                    reconstruct(source, case['crop'], total-1)
                self.assertEqual(source.calls, reads[:2])


if __name__ == '__main__':
    root = Path(sys.argv.pop(1))
    unittest.main()
