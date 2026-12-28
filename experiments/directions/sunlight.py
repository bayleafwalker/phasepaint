"""Compile diffuse lighting on a great circle directly to native palette keys."""
import argparse
import json
from pathlib import Path
import sys
import numpy as np
from phasegrid import quantize
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'signals'))
from convert import W, H, T, RESOLUTIONS, lower, pack, shared

U = np.array([1., 0., 0.])
V = np.array([0., .5, np.sqrt(.75)])


def project(normals, phases, levels, dither=False):
    if phases not in RESOLUTIONS or not 1 <= levels <= 256:
        raise ValueError('unsupported angle or amplitude resolution')
    if normals.shape[-1] != 3 or not np.isfinite(normals).all():
        raise ValueError('expected finite xyz normals')
    length = np.linalg.norm(normals, axis=-1)
    if np.any(length < 1e-8):
        raise ValueError('zero normal')
    x, y = (normals @ U)/length, (normals @ V)/length
    amp, angle = np.hypot(x, y), np.arctan2(y, x)
    strength = np.minimum(levels-1, (amp*levels).astype(int))
    shift = quantize(-angle * phases/(2*np.pi), phases, dither)
    return strength*phases + shift, amp, angle


def curves(levels):
    day = np.maximum(0, np.cos(np.arange(T)*2*np.pi/T))
    return np.rint(255*((np.arange(levels)+.5)/levels)[:, None]*day).astype(np.uint8)


def compile_map(normals, phases=64, levels=16, reuse=False, dither=False):
    if normals.shape != (H, W, 3):
        raise ValueError(f'expected {W}x{H} surface normals')
    keys, _, _ = project(normals, phases, levels, dither)
    palette = np.repeat(curves(levels)[:, :, None], 3, axis=2)
    raw = (np.zeros((H*W,3), np.uint8), keys.ravel(), palette, phases)
    return shared(*raw) if reuse else pack(*lower(*raw))


def dunes():
    # Analytic wind-etched relief with progressively narrower strata.
    y,x = np.mgrid[-1:1:complex(H), -2.4:2.4:complex(W)]
    bend = 5*y + 2.2*np.sin(1.7*x+1.5*y) + .38*np.sin(5*x-2*y)
    z = (.22*np.cos(bend)+.031*np.cos(3*bend+.2*x)+
         .009*np.cos(21*bend+3*np.sin(6*x+y))+.14*np.sin(4*x-3*y))
    dy, dx = np.gradient(z, 2/(H-1), 4.8/(W-1))
    return np.stack([-dx,-dy,np.ones_like(x)], axis=-1)


def benchmark():
    rng = np.random.default_rng(5)
    n = rng.normal(size=(200000, 3))
    n[:,2] = abs(n[:,2])
    theta = np.linspace(0,np.pi,97)
    for phases in (16,64,96,384):
        error = 0.
        for batch in np.array_split(n, 40):
            keys, amp, angle = project(batch, phases, 16)
            exact = amp[:,None]*np.maximum(0,np.cos(theta-angle[:,None]))
            level, shift = np.divmod(keys, phases)
            approx = (level[:,None]+.5)/16*np.maximum(0,np.cos(theta+shift[:,None]*2*np.pi/phases))
            error += np.sum((exact-approx)**2)
        yield phases, round(float(255*np.sqrt(error/(len(n)*len(theta)))),3)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--normals', type=Path, help='RGB xyz normal map, channels map 0..255 to -1..1')
    parser.add_argument('--phases', type=int, choices=RESOLUTIONS, default=64)
    parser.add_argument('--levels', type=int, default=16)
    parser.add_argument('--shared', action='store_true')
    parser.add_argument('--dither', action='store_true')
    args = parser.parse_args()
    if args.normals:
        with Image.open(args.normals) as im:
            if im.size != (W,H):
                parser.error('expected 1720x720 normal map')
            surface = np.asarray(im.convert('RGB'), dtype=float)/127.5-1
    else:
        surface = dunes()
    blob = compile_map(surface,args.phases,args.levels,args.shared,args.dither)
    with args.output.open('xb') as f:
        f.write(blob)
    print(json.dumps(dict(bytes=len(blob), reference_16_level_rmse=dict(benchmark()))))
