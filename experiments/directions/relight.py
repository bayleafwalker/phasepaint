"""Use an offline normal field to compile a tinted day on the lighthouse."""
from pathlib import Path
import argparse
import numpy as np
from PIL import Image
from sunlight import W, H, T, project, lower
from texture import pack


def relight(rgb, normals, phases=64, levels=16):
    if normals.shape != (H,W,3) or rgb.shape != normals.shape or levels*phases>4096:
        raise ValueError('expected full-size surface and at most 4096 keys')
    keys, _, _ = project(normals, phases, levels)
    # The pigment is preserved in the plate. Keys control the contribution
    # of cool ambient light, strongest when the surface turns away.
    t = np.arange(T)
    strength = (np.arange(levels)+.5)/levels
    daylight = strength[:,None]*np.maximum(0,np.cos(2*np.pi*t/T))
    alpha = np.rint(171*(1-daylight)).astype(np.uint8)
    _, native, curves = lower(None, keys.ravel(), alpha[...,None], phases)
    ramp = np.empty((24,len(curves),16,4),np.uint8)
    ramp[...,:3] = [11,23,57]
    ramp[...,3] = curves.reshape(-1,16,24).transpose(2,0,1)
    track = (np.arange(W*H),native,ramp,t%24*16+t//24,T)
    return pack(rgb,[track])


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('plate',type=Path)
    p.add_argument('normals',type=Path)
    p.add_argument('output',type=Path)
    args = p.parse_args()
    rgb = np.asarray(Image.open(args.plate).convert('RGB'))
    result = relight(rgb,np.load(args.normals,allow_pickle=False))
    with args.output.open('xb') as f:
        f.write(result)
