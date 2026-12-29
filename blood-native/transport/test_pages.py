"""Compiler boundary and evidence checks without Chromium."""
import gzip
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile
import unittest

from lfd import inflate
from pages import compile_pages, publish_pages
from test_revision import generated


class Pages(unittest.TestCase):
    def test_invalid(self):
        blob=generated(random.Random(12),True)
        for size in [0,-1,385]:
            with self.assertRaisesRegex(ValueError,'Expected'):
                compile_pages(blob,size)
        for bad in [blob+blob,blob[:-3],gzip.compress(inflate(blob)[:-4])]:
            with self.assertRaises(ValueError):
                compile_pages(bad,12)

    def test_empty_groups(self):
        # 384 valid empty poses still need a directory, including empty
        # group entries. It must fit the bounded manifest size.
        words=[0x3142464c,2,2,12,1,1,0,0xff123456,384,1,0,0xff223344,0,384]
        words+=[len(words)+385]*385
        data=struct.pack('<%dI'%len(words),*words)
        info,groups=compile_pages(gzip.compress(data),1)
        self.assertLessEqual(len(info),65536)
        self.assertEqual(len(groups),384)
        self.assertEqual(len(inflate(groups[0])),len(data))
        self.assertTrue(all(not inflate(g) for g in groups[1:]))

    def test_bounded_playback(self):
        words = [0x3142464c,6,1,12,1,1,0,0xff000000,6,1,0,0xffffffff,0,6]
        words.extend(21 + 2*i for i in range(7))
        for i in range(6):
            words.extend([i,i+1])
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            pack = folder/'tiny.gz'
            pack.write_bytes(gzip.compress(struct.pack('<33I', *words)))
            pin = publish_pages(pack, folder/'groups', 1)
            subprocess.run(['node', Path(__file__).with_name('cache-check.mjs'),
                            folder/'groups', pin], check=True, timeout=30)

    def test_evidence(self):
        rows=json.loads(Path(__file__).with_name('pages.json').read_text())['results']
        self.assertEqual(len(rows),7)
        for name,row in rows.items():
            self.assertLessEqual(row['firstProgramBytes'],row['rawBytes'])
            self.assertLessEqual(row['startBytes']+row['followingBytes'],row['allBytes'])
            if name.startswith('river'):
                self.assertEqual(row['firstGroups'],[0])
                self.assertLess(row['startBytes'],row['fullBytes'])
            self.assertGreater(row['manifestBytes'],0)


if __name__=='__main__':
    unittest.main()
