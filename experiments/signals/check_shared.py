"""Check compressed sharing and invalid references on both transports."""
import gzip
import os
from pathlib import Path
import struct
import subprocess
import tempfile

import numpy as np
from convert import expand, fit, lower, measure, pack, render, rgba, shared
from check import examples


def check(player):
    bar = next(v for k, v in examples() if k == 'bar')
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/'demo.qfp.gz'
        def seek(t):
            return subprocess.run([player, '--seek', 'demo', str(t)], capture_output=True,
                                  env={**os.environ, 'PP_PACK_DIR':tmp}, timeout=15)
        for phases in (96, 384):
            source = fit(bar, 2, phases=phases, raw=True)
            blob = shared(*source, phases)
            path.write_bytes(blob)
            model = lower(*source, phases)
            expected = render(*model)
            print(phases, len(blob), len(pack(*model)), measure(bar, model)['rmse'], flush=True)
            assert measure(bar, model)['rmse'] < 11
            for t in (0, 1, 15, 16, 23, 24, 191, 383, 10**12):
                result = seek(t)
                assert result.returncode == 0 and result.stdout == rgba(expand(expected[:, t%384])), t
            original = gzip.decompress(blob)
            tag = struct.pack('<II', 6, (len(source[2])+1)*384)
            i = original.rindex(tag)
            bad = []
            for delta, word in ((4,384), (8,0xffffffff), (12,384)):
                changed = bytearray(original)
                struct.pack_into('<I', changed, i+delta, word)
                path.write_bytes(gzip.compress(changed, mtime=0))
                assert seek(0).returncode == 1
                bad.append(str(path.with_suffix('.bad'+str(delta))))
                Path(bad[-1]).write_bytes(path.read_bytes())
            path.write_bytes(blob)
            subprocess.run(['node', Path(__file__).with_name('shared.cjs'), str(path), *bad], check=True)


if __name__ == '__main__':
    check(os.environ['PLAYER'])
