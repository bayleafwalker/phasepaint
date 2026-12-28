"""Fit 12 seconds, then compare against withheld samples and arbitrary seeks."""
from pathlib import Path
import os
import subprocess as sp
import sys
import tempfile

import numpy as np
from recover import GRID, compile_prefix, decode, expand, periods


def scene(t):
    y,x = np.indices(GRID)
    rgb = np.full((*GRID,3),[7,19,32],np.uint8)
    rgb[(x>15)&(x<25)&(y<30)] = [60+9*(t%13),25,45]
    rgb[(x>100)&(y>40)] = [3,20,190 if t%31==3 else 123]
    rgb[(y>50)&(x<90)&((x-t)%17<3)] = [114,225,171]
    return rgb


def main():
    rng = np.random.default_rng(42)
    noise = rng.integers(0,256,(512,144,3),dtype=np.uint8)
    assert not periods(noise).any()
    assert not periods(np.zeros_like(noise)).any()
    assert not periods(np.broadcast_to(np.arange(144)[None,:,None],noise.shape)).any()
    with tempfile.TemporaryDirectory() as d:
        clip = Path(d)/'study.mkv'
        sp.run(['ffmpeg','-nostdin','-v','error','-f','rawvideo','-s','172x72','-pix_fmt','rgb24',
                '-r','12','-i','-','-c:v','ffv1',clip],input=b''.join(scene(t).tobytes() for t in range(216)),check=True)
        source = decode(clip,216)
        payload, info = compile_prefix(source[:,:144])
        assert sorted(d for d,_ in info) == [13,17,31], info
        (Path(d)/'demo.qfp.gz').write_bytes(payload)
        os.environ['PP_PACK_DIR'] = d
        player = sys.argv[1]
        sp.run([player,'--check'],check=True)
        for t in [144,145,154,155,168,190,215,384,43200,1036800,2**32+7]:
            expected = source[:,t] if t<216 else scene(t).reshape(-1,3)
            raw = sp.check_output([player,'--seek','demo',str(t)])
            rgb = np.frombuffer(raw,np.uint8).reshape(-1,4)[:,:3]
            if '--inject' in sys.argv and t == 155:
                expected = scene(t+1).reshape(-1,3)
            assert np.array_equal(rgb,expand(expected).reshape(-1,3)), t
        print('FFV1 bytes',clip.stat().st_size,'pack bytes',len(payload),'(period, cells)',info)


if __name__ == '__main__':
    main()
