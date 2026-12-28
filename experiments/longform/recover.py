"""Find recurring RGB traces in the visual stream of a local clip."""
import argparse
import json
from pathlib import Path
import subprocess as sp

import numpy as np
from paint import H, W, pack

SCALE = 10
GRID = (H//SCALE, W//SCALE)


def decode(path, ticks):
    # Take only a bounded prefix. Do not retime it to an artificial loop.
    size = f'{GRID[1]}:{GRID[0]}'
    vf = f'fps=12,scale={size}:force_original_aspect_ratio=decrease:flags=area,pad={size}:(ow-iw)/2:(oh-ih)/2'
    if not path.is_file() or not 36 <= ticks <= 1152:
        raise ValueError('expected a local file and 36..1152 samples')
    data = sp.check_output(['ffmpeg','-nostdin','-v','error','-i',path.resolve(),'-an',
                            '-vf',vf,'-frames:v',str(ticks),'-pix_fmt','rgb24','-f','rawvideo','-'],
                           timeout=120)
    if len(data) != ticks*GRID[0]*GRID[1]*3:
        raise ValueError('clip shorter than requested sample window')
    return np.frombuffer(data,np.uint8).reshape(ticks,-1,3).transpose(1,0,2)


def periods(traces):
    """Lag error via zero-padded autocorrelation with exact overlap energies."""
    count, n, _ = traces.shape
    lag = np.arange(2, min(n//3, 384)+1)
    result = np.zeros(count, int)
    for start in range(0,count,256):
        x = traces[start:start+256].astype(float)
        x -= x.mean(1,keepdims=True)
        power = np.pad((x*x).sum(2).cumsum(1),((0,0),(1,0)))
        spectrum = np.fft.rfft(x, n=2*n, axis=1)
        corr = np.fft.irfft((abs(spectrum)**2).sum(2), n=2*n, axis=1)
        err = power[:,n-lag] + power[:,-1:] - power[:,lag] - 2*corr[:,lag]
        ratio = np.maximum(0,err)*n / ((n-lag)*np.maximum(1,power[:,-1:]))
        # Prefer the fundamental when several harmonics fit about equally.
        best = ratio.min(1)
        first = (ratio <= best[:,None]*1.1 + 1e-8).argmax(1)
        stable = (best < .08) & (power[:,-1] >= 3*n)
        # A smooth ramp also agrees with its immediate neighbours. Require
        # the same folded template to explain the entire observed window.
        for d in np.unique(lag[first[stable]]):
            rows = np.flatnonzero(stable & (lag[first] == d))
            phase = np.arange(n)%d
            means = np.zeros((d,len(rows),3))
            np.add.at(means,phase,x[rows].transpose(1,0,2))
            means /= np.bincount(phase)[:,None,None]
            error = ((x[rows]-means[phase].transpose(1,0,2))**2).sum((1,2))
            result[start+rows[error < .05*power[rows,-1]]] = d
    return result


def expand(a):
    return a.reshape(*GRID,*a.shape[1:]).repeat(SCALE,0).repeat(SCALE,1)


def compile_prefix(traces):
    if traces.shape[0] != np.prod(GRID) or traces.shape[2:] != (3,) or not 36 <= traces.shape[1] <= 1152:
        raise ValueError('expected a 172x72 RGB study at 12 Hz')
    period = periods(traces)
    tracks = []
    plate = traces.mean(1).round().astype(np.uint8)
    ticks = np.arange(384)
    remaining = (32 << 20) - W*H*4 - 4096
    for d in np.argsort(-np.bincount(period)):
        if not d or len(tracks) >= 64:
            continue
        idx = np.flatnonzero(period == d)
        if not len(idx):
            continue
        # Fold complete repeats into a denoised cycle, retaining exact RGB.
        n = traces.shape[1]//d
        cycles = traces[idx,:n*d].reshape(len(idx),n,d,3).mean(1).round().astype(np.uint8)
        colors, ids = np.unique(cycles.reshape(len(idx),-1),axis=0,return_inverse=True)
        ids = ids.ravel()
        for start in range(0,len(colors),256):
            if len(tracks) >= 64:
                break
            use = (ids >= start) & (ids < start+256)
            cells = np.full(len(plate),-1)
            cells[idx[use]] = (ids[use]-start)*16
            keys = expand(cells).ravel()
            pos = np.flatnonzero(keys >= 0)
            palette = colors[start:start+256].reshape(-1,d,3)
            ramp = np.full((24,len(palette),16,4),255,np.uint8)
            ramp[:,:,:,:3] = palette[:,(ticks*d+383)//384 % d].reshape(-1,16,24,3).transpose(2,0,1,3)
            cost = len(pos)*8 + ramp.nbytes + 384*4 + 20
            if cost > remaining:
                continue
            remaining -= cost
            tracks.append((pos,keys[pos],ramp,(ticks%24)*16+ticks//24,int(d)))
    if not tracks:
        raise ValueError('no stable repetitions, try a longer sample or keep the video')
    return pack(expand(plate),tracks), [(t[-1],len(t[0])//SCALE**2) for t in tracks]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('clip',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--ticks',type=int,default=144)
    a = parser.parse_args()
    payload, coverage = compile_prefix(decode(a.clip,a.ticks))
    with a.output.open('xb') as f:
        f.write(payload)
    print(json.dumps(dict(bytes=len(payload),tracks=coverage,
                          held_cells=int(np.prod(GRID))-sum(c for _,c in coverage))))


if __name__ == '__main__':
    main()
