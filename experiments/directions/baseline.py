"""Small Javid–Mould style shared-index palette-cycle baseline.

This is a diagnostic approximation for tiny synthetic clips, not a reproduction
of the paper's full stochastic optimizer.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import numpy as np

SIGNALS = Path(__file__).resolve().parents[1] / "signals"
sys.path.insert(0, str(SIGNALS))
from convert import fit as native_fit, render as native_render  # noqa: E402


def controls(seed=2024, frames=24, height=8, width=12):
    """Return deterministic moving-bar and textured cyclic RGB clips, uint8 T,H,W,C."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[:height, :width]
    tex = rng.integers(0, 25, size=(height, width))
    clips = []
    for kind in ("bar", "textured"):
        clip = []
        for t in range(frames):
            phase = 2*np.pi*t/frames
            base = np.stack((25 + 2*x, 35 + 2*y, 70 + x), axis=-1).astype(float)
            if kind == "bar":
                center = (t * width / frames) % width
                stripe = np.exp(-((x-center+width/2) % width-width/2)**2 / 1.8)
                base += stripe[..., None] * np.array([185, 140, 70])
            else:
                wave = 0.5 + 0.5*np.cos(2*np.pi*(x/5 + y/8) - phase)
                checker = ((x+y)%2)[...,None]
                base += wave[...,None] * np.array([50, 105, 145])
                base += checker * np.array([20, 12, 8]) + tex[...,None]
            clip.append(np.clip(base, 0, 255).astype(np.uint8))
        clips.append(np.stack(clip))
    return {"bar": clips[0], "textured": clips[1]}


def bilateral_operators(frames, spatial_sigma=1.5, color_sigma=35.0):
    """Per-frame 5x5 bilateral matrices; tiny diagnostic sizes only."""
    f, h, w, _ = frames.shape
    n = h*w
    yy, xx = np.mgrid[:h, :w]
    coords = np.stack((yy.ravel(), xx.ravel()), axis=1)
    rgb = frames.reshape(f, n, 3).astype(float)
    operators = np.zeros((f, n, n), dtype=np.float64)
    offsets = [(dy, dx) for dy in range(-2,3) for dx in range(-2,3)]
    for t in range(f):
        for p,(y,x) in enumerate(coords):
            weights=[]; targets=[]
            for dy,dx in offsets:
                qy,qx=y+dy,x+dx
                if 0 <= qy < h and 0 <= qx < w:
                    q=qy*w+qx
                    ds=dy*dy+dx*dx
                    dc=np.sum((rgb[t,p]-rgb[t,q])**2)
                    weights.append(np.exp(-ds/(2*spatial_sigma**2)-dc/(2*color_sigma**2)))
                    targets.append(q)
            weights=np.asarray(weights); weights/=weights.sum()
            operators[t,p,targets]=weights
    return operators


def fit_shared_palette(frames, palette_size=4, iterations=5, seed=2024,
                       spatial_sigma=1.5, color_sigma=35.0):
    """Alternate a fixed spatial index map and per-frame palette least squares."""
    frames=np.asarray(frames,dtype=np.uint8)
    if frames.ndim != 4 or frames.shape[-1] != 3:
        raise ValueError("frames must be (time,height,width,3) RGB")
    f,h,w,_=frames.shape; n=h*w
    if not 1 <= palette_size <= min(n,256) or iterations < 1:
        raise ValueError("invalid palette size or iteration count")
    rng=np.random.default_rng(seed)
    index=rng.integers(palette_size,size=n,dtype=np.int32)
    operators=bilateral_operators(frames,spatial_sigma,color_sigma)
    source=frames.reshape(f,n,3).astype(float)
    smooth_source=np.einsum('fij,fjc->fic',operators,source)
    palette=np.zeros((f,palette_size,3),float)
    for _ in range(iterations):
        onehot=np.eye(palette_size)[index]
        design=np.einsum('fij,jk->fik',operators,onehot)
        for t in range(f):
            palette[t]=np.linalg.lstsq(design[t],smooth_source[t],rcond=None)[0]
        palette=np.clip(palette,0,255)
        output=palette[:,index,:]
        smooth_output=np.einsum('fij,fjc->fic',operators,output)
        residual=smooth_output-smooth_source
        # Sequential 3-colour sweep; candidate cost includes every affected smoothed
        # pixel (the column of the bilateral operator), with seeded soft choices.
        for p in rng.permutation(n):
            old=index[p]
            costs=np.empty(palette_size,float)
            for k in range(palette_size):
                delta=palette[:,k]-palette[:,old]
                change=operators[:,:,p,None]*delta[:,None,:]
                costs[k]=np.square(residual+change).sum()
            # Annealed soft-min, a simple seeded approximation of the paper's
            # error-weighted stochastic assignment distribution.
            temperature=max(0.02, 0.16*(1-(_/max(iterations-1,1))))
            logits=-(costs-costs.min())/(temperature*max(costs.min(),1.0))
            probability=np.exp(np.clip(logits,-60,0)); probability/=probability.sum()
            new=int(rng.choice(palette_size,p=probability))
            if new != old:
                change=operators[:,:,p,None]*(palette[:,new]-palette[:,old])[:,None,:]
                residual += change
                index[p]=new
        # Next palette step refits against the updated fixed index map.
    output=palette[:,index,:].reshape(f,h,w,3).round().clip(0,255).astype(np.uint8)
    return index.reshape(h,w),palette.round().clip(0,255).astype(np.uint8),output


def metrics(source, output, spatial_sigma=1.5, color_sigma=35.0):
    source=np.asarray(source,dtype=np.float32); output=np.asarray(output,dtype=np.float32)
    op=bilateral_operators(source.astype(np.uint8),spatial_sigma,color_sigma)
    smooth_a=np.einsum('fij,fjc->fic',op,source.reshape(len(source),-1,3))
    smooth_b=np.einsum('fij,fjc->fic',op,output.reshape(len(output),-1,3))
    return {"raw_rmse":round(float(np.sqrt(np.mean((source-output)**2))),6),
            "smoothed_rmse":round(float(np.sqrt(np.mean((smooth_a-smooth_b)**2))),6)}


def compare_native(frames, palette_size=4, seed=2024, iterations=5):
    """Compare paper-style shared-map output with existing 384-tick native cycle fit."""
    frames=np.asarray(frames,dtype=np.uint8)
    repeated=np.tile(frames,(384//len(frames),1,1,1))
    traces=repeated.reshape(384,-1,3).transpose(1,0,2)
    model=native_fit(traces,budget=palette_size,phases=16)
    native=native_render(*model).transpose(1,0,2).reshape(repeated.shape)
    index,_,baseline=fit_shared_palette(frames,palette_size,iterations=iterations,seed=seed)
    baseline384=np.tile(baseline,(384//len(frames),1,1,1))
    return {"unique_indices":int(np.unique(index).size),"shared_map":metrics(repeated,baseline384),"native_cyclic_fit":metrics(repeated,native),
            "native_fit_info":{"curves":len(model[2]),"tracked_pixels":int((model[1]>=0).sum())}}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--seed",type=int,default=2024)
    ap.add_argument("--iterations",type=int,default=5)
    ap.add_argument("--output",type=Path)
    args=ap.parse_args()
    result={}
    for name,clip in controls(args.seed).items():
        result[name]={"seed":args.seed,"iterations":args.iterations,
                      "comparison":compare_native(clip,seed=args.seed,iterations=args.iterations)}
    encoded=json.dumps(result,indent=2)+"\n"
    if args.output: args.output.write_text(encoded)
    print(encoded,end="")

if __name__ == "__main__": main()
