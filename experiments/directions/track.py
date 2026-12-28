"""Estimate apparent travel in actual native frames along the authored axis."""
import json
import os
from pathlib import Path
import tempfile
import subprocess
from scipy import ndimage
import numpy as np
from PIL import Image
from texture import LUMA, H, W, selectors

ROOT = Path(__file__).resolve().parent


def travel(a,b,region,direction,wavelength):
    # Use the deepest nonempty interior that still represents 2,000 pixels.
    radius = ndimage.distance_transform_edt(region)
    depth = min(wavelength, int(np.partition(radius.ravel(),-2000)[-2000]))
    if depth < 1:
        raise ValueError('insufficient interior coverage')
    y,x = np.nonzero(radius >= depth)
    y,x = y[::4],x[::4]
    dx,dy = np.asarray(direction)/np.linalg.norm(direction)
    a = a - ndimage.gaussian_filter(a,wavelength)
    b = (b - ndimage.gaussian_filter(b,wavelength))[y,x]
    shifts = np.linspace(-wavelength/2,wavelength/2,49)
    scores = []
    for s in shifts:
        moved = ndimage.map_coordinates(a,[y-s*dy,x-s*dx],order=1,mode='nearest')
        scores.append(np.corrcoef(moved,b)[0,1])
    if not np.all(np.isfinite(scores)):
        raise ValueError('cannot track constant texture')
    i = int(np.argmax(scores))
    return dict(pixels=len(y), depth=depth, best_px=round(float(shifts[i]),3),
                best_ncc=round(float(scores[i]),4), zero_ncc=round(float(scores[24]),4))


def study(player):
    plate=np.asarray(Image.open(ROOT.parents[1]/'demo.png').convert('RGB'))
    regions=selectors(plate)
    with tempfile.TemporaryDirectory() as d:
        def seek(t):
            raw=subprocess.check_output([player,'--seek','demo',str(t)],env={**os.environ,'PP_PACK_DIR':d})
            return np.frombuffer(raw,np.uint8).reshape(H,W,4)[...,:3] @ LUMA
        for name,axis,lam in [('water',(-.125,1.),14),('clouds',(.8,.6),28)]:
            Path(d,'demo.qfp.gz').write_bytes((ROOT/(name+'.qfp.gz')).read_bytes())
            a,b=seek(43),seek(139)
            region=regions[name]
            same=travel(a,a,region,axis,lam)
            if same['best_px'] != 0:
                raise AssertionError('static control moved')
            yield name,travel(a,b,region,axis,lam)


if __name__=='__main__':
    print(json.dumps(dict(study(os.environ['PLAYER'])),indent=2))
