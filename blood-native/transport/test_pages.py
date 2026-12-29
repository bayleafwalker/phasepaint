"""Compiler boundary and evidence checks without Chromium."""
import gzip
import json
from pathlib import Path
import random
import struct
import subprocess
import tempfile
import unittest

from lfd import inflate, transform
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

    def test_long_directories(self):
        for count in (3600, 4096, 4097):
            start = 15 + count
            words = [0x3142464c, 1, 1, 60, 1, 1, 0, 0xff000000, count, 1, 0,
                     0xffffffff, 0, count] + [start] * count + [start + 2, 0, 1]
            raw = struct.pack(f'<{len(words)}I', *words)
            if count > 4096:
                with self.assertRaisesRegex(ValueError, 'Invalid layer'):
                    transform(raw)
                continue
            packed = transform(raw)
            self.assertEqual(transform(packed, decode=True), raw)
            for data in (raw, packed):
                _, groups = compile_pages(gzip.compress(data), 60)
                self.assertEqual(len(groups), (count + 59) // 60)
                with self.assertRaisesRegex(ValueError, 'Too many groups'):
                    compile_pages(gzip.compress(data), 1)

    def test_default_step_low_rate_long_program(self):
        # A low sampling rate does not bound the number of authored poses.
        count = 4096
        start = 15 + count
        words = [0x3142464c,1,1,1,1,1,0,0xff000000,count,1,0,
                 0xffffffff,0,count] + [start]*count + [start+2,0,1]
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            pack = folder/'one-hz.gz'
            pack.write_bytes(gzip.compress(struct.pack(f'<{len(words)}I', *words)))
            pin = publish_pages(pack, folder/'groups')
            m = json.loads((folder/'groups'/'pages.json').read_text())
            self.assertEqual(m['step'], 11)
            self.assertEqual(len(m['groups']), 373)
            self.assertEqual(m['groups'][-1]['rawBytes'], 8)
            subprocess.run(['node', Path(__file__).with_name('sparse-check.mjs'),
                            folder/'groups', pin], check=True, timeout=30)
            self.assertRaises(ValueError, compile_pages, pack.read_bytes(), 1.5)
            self.assertRaises(ValueError, compile_pages, pack.read_bytes(), True)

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
