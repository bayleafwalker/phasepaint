"""Lossless and lossy regional controls with a native pixel oracle."""
import argparse
import json
from adaptive import compile_clip, verify, choose, low_rank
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


def rank2_assignment_check():
    # Regression: on this deterministic fixture, the last PCA centroid update
    # and byte quantisation used to leave one ID pointing at a worse template.
    rng = np.random.default_rng(29)
    histories = rng.integers(256, size=(32,16,3), dtype=np.uint8)
    ids, templates = low_rank(histories, 4)
    distances = ((histories[:,None].astype(np.int32) - templates[None].astype(np.int32))**2).sum((2,3))
    np.testing.assert_array_equal(ids, distances.argmin(1))

    # Positive phase-offset case from the local review: both independent
    # histories remain exactly representable in the four-curve Rank2 bank.
    t = np.arange(32)
    pulse = np.rint(127.5 + 127.5*np.sin(2*np.pi*t/16)).astype(np.uint8)
    phase = np.zeros((32,1,2,3), dtype=np.uint8)
    phase[:,0,0,0] = pulse
    phase[:,0,1,2] = np.roll(pulse, 8)
    _, candidates = choose(phase, 4096, 4, 1, report_candidates=True)
    rank2 = next(row for row in candidates if row['method'] == 'rank2')
    assert rank2['rmse'] == 0 and rank2['delta_rmse'] == 0, rank2

    # Deliberately negative capacity control: a one-centre low-rank palette
    # cannot explain independent noise and must report nonzero residual error.
    noise = np.random.default_rng(71).integers(256, size=(32,8,8,3), dtype=np.uint8)
    _, candidates = choose(noise, 1, 1, 1, report_candidates=True)
    rank2 = next(row for row in candidates if row['method'] == 'rank2')
    assert rank2['rmse'] > 20, rank2


def spatial_motion_check():
    rng = np.random.default_rng(20261229)
    base = rng.integers(256, size=(64,64,3), dtype=np.uint8)
    y, x = np.indices((64,64))
    shifts = [(t, (7*t)%64) for t in range(32)]
    diagonal = np.stack([base[(y-dy)%64, (x-dx)%64] for dx,dy in shifts])
    _, candidates = choose(diagonal, 256, 16, 0, report_candidates=True)
    motion = next((row for row in candidates if row['method'] == 'motion'), None)
    assert motion is not None, 'diagonal translation was skipped'
    assert motion['rmse'] == 0 and motion['delta_rmse'] == 0, motion
    blob, report, out = compile_clip(diagonal, 3.2, tile=64, curves=16)
    assert report['methods'].get('motion') == 1, report['methods']
    np.testing.assert_array_equal(out, diagonal)

    # Negative control: unrelated frames can have a spurious FFT peak, but
    # the translation must remain worse than a non-motion candidate.
    noise = rng.integers(256, size=(32,32,32,3), dtype=np.uint8)
    best, candidates = choose(noise, 256, 16, 0, report_candidates=True)
    motion = next((row for row in candidates if row['method'] == 'motion'), None)
    assert motion is not None and motion['rmse'] > 60, motion
    assert best[1] != 'motion', best[1]
    return blob, report, out


def scene_cut_fallback_check():
    # One tile has two incompatible temporal behaviours separated by a hard
    # cut: a translating bar, then a different held image. A cycle dictionary
    # smears the two halves, while the exact history candidate preserves both.
    rng = np.random.default_rng(411)
    n = 32
    t, y, x = np.indices((n, 16, 16))
    cut = np.zeros((n, 16, 16, 3), dtype=np.uint8)
    cut[:16] = ((x[:16] == t[:16] % 16) * 255)[..., None]
    cut[16:] = rng.integers(256, size=(16, 16, 16, 3), dtype=np.uint8)
    best, candidates = choose(cut, 4096, 2, 1, report_candidates=True)
    rows = {row['method']: row for row in candidates}
    assert rows['exact']['rmse'] == 0, rows
    assert rows['cycle']['rmse'] > 50, rows
    assert best[1] == 'exact', (best[1], rows)

    # Negative cut control: coherent low-contrast periodic motion is cheaper
    # as a shared cycle and must not trigger an unconditional exact fallback.
    phase = (y[0] * 3 + x[0] * 5) % 16
    pulse = (128 + 8 * np.sin(2 * np.pi * (t + phase) / 16)).round().astype(np.uint8)
    pulse = np.repeat(pulse[..., None], 3, axis=-1)
    periodic, periodic_candidates = choose(pulse, 256, 16, 1, report_candidates=True)
    cycle = next(row for row in periodic_candidates if row['method'] == 'cycle')
    assert cycle['rmse'] == 0 and periodic[1] == 'cycle', (periodic[1], periodic_candidates)
    return {'cut': rows, 'periodic_best': periodic[1], 'periodic_cycle': cycle}


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--player')
    args=p.parse_args()
    rank2_assignment_check()
    motion_blob, motion_report, motion_out = spatial_motion_check()
    cut_report = scene_cut_fallback_check()
    print(json.dumps({'scene_cut_and_fallback': cut_report}), flush=True)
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
        verify(args.player,motion_blob,motion_out,motion_report['repeats'])
        preview[0,0,0,0]^=1
        try:
            verify(args.player,cheap,preview,lossy['repeats'])
        except ValueError as exc:
            assert 'native mismatch' in str(exc)
        else:
            raise AssertionError('wrong prediction accepted')
    print('Regional selection, error budget, shared clocks, invalid inputs and replay passed')
