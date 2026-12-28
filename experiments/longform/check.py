"""Independent native clock and paired-stencil controls. Run with a player path."""
import gzip
import os
from pathlib import Path
import subprocess as sp
import sys
import tempfile

import numpy as np
from paint import W, H, cove, edges, pack, read, words

HERE = Path(__file__).resolve().parent
D = (96, 156, 372)
TIMES = (0, 1, 95, 96, 155, 156, 371, 372, 383, 384, 720, 38688,
         43200, 1036800, 2**32+97, 2**48+31, 2**53-1)


def run(*args, expected=0):
    p = sp.run([sys.argv[1], *map(str,args)], capture_output=True, timeout=60)
    if p.returncode != expected:
        raise AssertionError((args,p.returncode,p.stderr))
    return p.stdout


def frame(t):
    return np.frombuffer(run('--seek','demo',t),np.uint8).reshape(-1,4)


def fixture():
    # The low two channels store the pose index. All other pixels stay fixed.
    raw = b'QFP1'+words(W,H,384,3,0)+words(0xff000000)*(H*W)
    for i in range(3):
        raw += words(1,16,24,i,0)+words(*(0xff000000+j for j in range(384)))+words(*range(384))
    return raw + bytes(384*4)


def check(path):
    raw = fixture()
    clocks = b'CLKS'+words(*D)
    for tail in (b'CLKS', clocks[:-4], b'CLKS'+words(0,156,372), clocks+clocks,
                 clocks+b'TINT'+words(0,2,1), clocks+b'TINT', clocks+b'bad!'):
        path.write_bytes(gzip.compress(raw+tail))
        run('--seek','demo',0,expected=1)
    path.write_bytes(gzip.compress(raw+(b'' if '--inject' in sys.argv else clocks)))
    for t in TIMES:
        values = frame(t)[:3,:2].copy().view('<u2').ravel().tolist()
        assert values == [(t%d)*384//d for d in D], (t, values)
    for t in (-1, 2**53, 'bad'):
        run('--seek','demo',t,expected=2)
    run('--check')
    print('clock control passed, 17 seeks, 7 damaged packs, 3 bad times')
    # One slow light, one fast light. Test a true-colour plate and rounding.
    base = np.arange(W*H,dtype='<u4').view(np.uint8).reshape(H,W,4)[:,:,:3].copy()
    offsets = np.arange(0,W*H,113)
    ramp = np.full((1,16,4),[5,126,251,0],np.uint8)
    ramp[0,:,3] = np.arange(16)*17
    steps = np.arange(384)//24
    path.write_bytes(pack(base,[(offsets, offsets*0, ramp, steps, 1036800)]))
    run('--check')
    for t in (0, 64800, 518400, 1036799, 1036800, 2**48+31):
        f = frame(t)
        alpha = (t%1036800)*16//1036800*17
        expected = base.reshape(-1,3).astype(int)
        expected[offsets] = (expected[offsets]*(255-alpha)+np.array([5,126,251])*alpha+127)//255
        assert np.array_equal(f[:,:3], expected) and np.all(f[:,3]==255)
    print('1,238,400 distinct source colours, six exact tint seeks')
    os.environ['PP_PACK_DIR'] = str(HERE)
    rgb = read(HERE.parents[1]/'demo.png','RGB')
    mask = cove(rgb)
    samples = list(edges(rgb,mask))
    pos, colors, shifts = map(np.asarray,zip(*samples))
    assert len(pos) == len(set(pos)) == 4288
    interior = np.flatnonzero(mask & np.roll(mask,1,1) & np.roll(mask,-1,1))
    flat = rgb.reshape(-1,3)
    y,x = np.ogrid[:H,:W]
    sun = np.flatnonzero((y-319)**2+(x-633)**2 < 17**2)
    same_ink = [sun[(flat[sun] == c).all(1)] for c in np.unique(flat[sun],axis=0)]
    for t in [*range(0,97,6),97,384,43200,1036800]:
        f = frame(t)[:,:3]
        assert all((f[g] == f[g[0]]).all() for g in same_ink), ('split sun', t)
        assert np.array_equal(f[interior],flat[interior])
        on = ((t%97)*16//97+shifts)%16
        active = (on>=2)&(on<7)
        pairs = active.reshape(-1,4)
        assert np.array_equal(pairs[:,0],pairs[:,1]) and np.array_equal(pairs[:,2],pairs[:,3])
        assert not (pairs[:,0]&pairs[:,2]).any()
        assert np.array_equal(f[pos],np.where(active[:,None],colors,flat[pos]))
    print(len(pos),'edge samples and',len(interior),'protected core pixels passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as d:
        os.environ['PP_PACK_DIR'] = d
        check(Path(d)/'demo.qfp.gz')
