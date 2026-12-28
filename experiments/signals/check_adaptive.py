"""Lossless and lossy regional controls with a native pixel oracle."""
import argparse
import json
from adaptive import compile_clip, verify, choose
import numpy as np


def example():
    rng = np.random.default_rng(39)
    colors = rng.integers(256,size=(32,3),dtype=np.uint8)
    t,y,x = np.indices((32,32,32))
    still = np.broadcast_to(colors[x[0]], x.shape+(3,))
    exact = colors[(t*(x%3+1))%32]
    cycle = colors[(t+2*((x*y+y)%16))%32]
    plate = rng.integers(256,size=(32,32,3),dtype=np.uint8)
    shift = plate[(y+t//8)%32,(x+t//4)%32]
    a = rng.integers(-45,46,size=(32,32))
    b = rng.integers(-45,46,size=(32,32))
    light = 128+a*np.sin(t*.3)+b*np.cos(t*.17)
    rank = np.repeat(light[:,:,:,None],3,axis=3).round().astype(np.uint8)
    return np.concatenate([still,exact,cycle,shift,rank],axis=2)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--player')
    args=p.parse_args()
    frames=example()
    # Compare exact histories and learned cycles on the same changing tile.
    # This avoids attributing the whole-pack rank2 result to the cycle model.
    _, candidates = choose(frames[:, :, 128:160], 4096, 4, 1, report_candidates=True)
    by_method = {row['method']: row for row in candidates}
    exact, cycle = by_method['exact'], by_method['cycle']
    print(json.dumps({'same_tile_exact_vs_cycle': {'exact': exact, 'cycle': cycle}}), flush=True)
    assert exact['rmse'] == 0 and exact['delta_rmse'] == 0
    assert cycle['rmse'] > 0 and cycle['bytes'] < exact['bytes']
    blob,report,out=compile_clip(frames,3.2,tile=32,curves=4)
    print(json.dumps(report),flush=True)
    if args.player:
        verify(args.player,blob,out,report['repeats'])
    np.testing.assert_array_equal(out,frames)
    cheap,lossy,preview=compile_clip(frames,3.2,tile=32,curves=4,penalty=5)
    print(json.dumps(lossy),flush=True)
    assert set(lossy['methods'])=={'still','cycle','motion','rank2','exact'}
    np.testing.assert_array_equal(preview[:,:,:128],frames[:,:,:128])
    assert len(cheap)<len(blob)*.5 and 0<lossy['rmse']<5
    for bad,options in [(frames[:31],{}),(frames.astype(float),{}),(frames,{'curves':0}),
                        (frames,{'penalty':float('nan')}),(frames,{'tile':512})]:
        try:
            compile_clip(bad,3.2,**options)
        except ValueError:
            continue
        raise AssertionError('accepted invalid input')
    # Random phase layout rules out a single spatial translation.
    rng=np.random.default_rng(42)
    shifts=rng.integers(0,96,size=(32,32))
    trace=rng.integers(256,size=(96,3),dtype=np.uint8)
    fine=trace[(np.arange(96)[:,None,None]+shifts)%96]
    tuned,report,expected=compile_clip(fine,8,tile=32,curves=1,phases=96)
    assert 'fine' in report['methods'],report
    np.testing.assert_array_equal(expected,fine)
    if args.player:
        verify(args.player,tuned,expected,report['repeats'])
    # 81 regions sharing a single clock, with clipped final row and column.
    grid=np.broadcast_to(frames[:,0,32,None,None],(32,65,68,3))
    merged,stats,sample=compile_clip(grid,3.2,tile=8,curves=1)
    assert stats['tracks']==1
    np.testing.assert_array_equal(sample,grid)
    if args.player:
        verify(args.player,cheap,preview,lossy['repeats'])
        verify(args.player,merged,sample,stats['repeats'])
        preview[0,0,0,0]^=1
        try:
            verify(args.player,cheap,preview,lossy['repeats'])
        except ValueError as exc:
            assert 'native mismatch' in str(exc)
        else:
            raise AssertionError('wrong prediction accepted')
    print('Regional selection, error budget, shared clocks, invalid inputs and replay passed')
