"""Small deterministic edit/failure suite. No network, player or source clip."""
import gzip
from pathlib import Path
import random
import struct
import subprocess
import sys
import tempfile
import unittest

from check_revision import controls
from lfd import convert, inflate
from revision import digest, make, restore


def generated(rng, packed):
    # Variable layer counts and poses, including empty layers and new
    # spans before old positions. Use high addresses in the last row.
    words = [0x3142464c, 1720, 720, 24, 1, rng.randint(1,4), 0, 0xff000000, 97, 3, 0]
    for _ in range(words[5]):
        count = rng.randint(1,8)
        words.extend([0xff000000+rng.randrange(1<<24), 0, count])
        table = len(words)
        words.extend([0]*(count+1))
        for pose in range(count):
            words[table+pose] = len(words)
            for x in sorted(rng.sample(range(1720), rng.randint(0,20))):
                words.extend([719*1720+x,719*1720+x+1])
        words[table+count] = len(words)
    raw = struct.pack('<%dI'%len(words), *words)
    data = gzip.compress(raw,compresslevel=6,mtime=0)
    return convert(data,'pack') if packed else data


class Revisions(unittest.TestCase):
    def test_roundtrip(self):
        rng = random.Random(731)
        old = generated(rng, False)
        for i in range(100):
            new = generated(rng, bool(i&2))
            patch = make(old,new)
            self.assertEqual(restore(old,patch,digest(patch)),new)
            old = new

    def test_base_gzip_independent(self):
        _, old, new = next(controls())
        patch = make(old,new)
        alternate = gzip.compress(inflate(old),compresslevel=1,mtime=88)
        self.assertNotEqual(alternate, old)
        self.assertEqual(restore(alternate,patch,digest(patch)), new)
        same = make(new,new)
        self.assertEqual(restore(new,same,digest(same)),new)
        with self.assertRaisesRegex(ValueError,'Unexpected transport'):
            make(old,gzip.compress(b'bad!'*15))
        with self.assertRaisesRegex(ValueError,'Unsupported gzip'):
            make(old,alternate)

    def test_cli(self):
        _,ferry,edited = list(controls())[1]
        _,mole,_ = list(controls())[2]
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            for file,data in [('base',ferry),('target',edited),('other',mole)]:
                (folder/file).write_bytes(data)
            def call(*args, ok=False):
                p = subprocess.run([sys.executable,'-B',Path(__file__).with_name('revision.py'),*args],
                                   cwd=folder,capture_output=True,text=True,timeout=10)
                self.assertEqual(p.returncode,0 if ok else 2,p.stderr)
                return p.stdout.strip()
            pin = call('make','base','target','patch',ok=True)
            call('make','other','base','waste')
            call('apply','other','patch','stale',pin)
            call('apply','base','patch','bad','00')
            call('apply','base','patch','base',pin)
            for name in ['waste','stale','bad']:
                self.assertFalse((folder/name).exists())
            self.assertEqual((folder/'base').read_bytes(),ferry)
            call('apply','base','patch','restored',pin,ok=True)
            self.assertEqual((folder/'restored').read_bytes(),edited)


if __name__ == '__main__':
    unittest.main()
