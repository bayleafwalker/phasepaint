"""One fixed camera. Heat is extracted at every native pixel, then tiled."""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter as blur
import sys, subprocess, json

W,H=3840,2160
PERIODS=[225,240,180,200,720]
# Warm and cool medians grouped by luma in the original exposure.
# Lift the darkest stops slightly to keep the logs distinct on a dim display.
INK='0a0909 110f0d 1a160f 251e17 362a22 49372d 5f493c 735948 8d6e59 a28167 b69279 cfad92 e5c8aa f5dfbd'.split()
COBALT='100e13 17141b 211c2c 2f2843 3d3559 4e4872 61587f 786e8e 8b829b 9c96a4'.split()
FIRE='773b2c ae552e d79560 e9b47a f5d6a5 ffebc9 fffee6'.split()
COLORS=INK+COBALT+FIRE
CUTS=[102,126,153,181,205,224]


def choose(out,band):
    # Score the repeated first pose *against* the next real exposure.
    # Also compare the adjacent samples on both sides to reject reversals.
    low=np.fromfile(out/'reduced','u1').reshape(720,90,160).astype('f')
    windows=[]
    for c,n in enumerate(PERIODS[:4]):
        active=(band[12::24,12::24]==c)&(low.max(0)>96)
        heat=low[:,active].clip(78)
        errors=np.abs(heat[n:]-heat[:-n]).mean(1)
        score=errors[1:-1]+.45*(errors[:-2]+errors[2:])
        windows.append(int(score.argmin())+1)
    return windows


def surface(out):
    exposures=np.memmap(out/'plates','u1','r',shape=(20,H,W))
    base=exposures.min(0).astype('f')
    mean=exposures.mean(0,dtype='f')
    first=np.memmap(out/'first.rgb','u1','r',shape=(H,W,3))
    cobalt=blur(first[:,:,2].astype('f')-first[:,:,0],6)
    y,x=np.ogrid[0:H,0:W]
    # The static print is cut below the flame envelope. Lift the charred
    # bark and ember bed, leaving the edges of the hearth in indigo.
    # Keep the timber grain under the fire. The first exposure is behind
    # a wire guard. Average over a mesh cell before taking the relief,
    # and taper its influence where flames crossed that exposure.
    from scipy.ndimage import uniform_filter
    first_light=uniform_filter(first[:,:,1].astype('f'),23)
    value=blur(base,3)
    wood=blur(first_light,6)
    relief=wood-uniform_filter(wood,101)
    grain=(value-uniform_filter(value,95))
    weight=np.clip((63-wood)/31,0,1)*np.clip((55-mean)/19,0,1)
    vignette=((x-1800)/1830)**2+((y-1240)/1370)**2
    lum=11+1.37*(value-20)+1.55*grain+weight*(1.9*relief+.25*(wood-value+14))
    lum+=.16*np.minimum(mean-base,46)-13*vignette
    rock=np.digitize(lum,[13,20,26,32,38,45,54,67,84,108,138,169,205])
    blue=np.digitize(cobalt+0.28*value,[16,23,31,43,60,78,102,132,165])
    plate=np.where((cobalt>5)&(base>30),len(INK)+blue,rock)
    # Move the principal silhouettes with the measured flame. Let the
    # dark bases stay blue and lift red-hot cracks into the surface.
    embers=blur(first[:,:,0].astype('f')-first[:,:,1],3)
    plate=np.where((embers>45)&(value>52),len(INK)+len(COBALT)+np.digitize(value,[68,80,95,115,137]),plate)
    from timber import carve
    return carve(plate,base,len(INK)+len(COBALT)),base,exposures


def print_plate(out):
    plate,base,exposures=surface(out)
    y,x=np.ogrid[0:H,0:W]
    # Follow the least luminous corridor between adjacent flames. The
    # middle cut curves far left over the flaring tips, then slips between
    # the blue logs. Optimise on all source frames, before splitting tiles.
    low=np.memmap(out/'reduced','u1','r',shape=(720,90,160))
    energy=(np.maximum(low.astype('f')-75,0)**2).mean(0)
    band=np.zeros((H,W),dtype='u1')
    for lower,upper,anchor in [(545,708,658),(740,1070,920),(1450,1790,1670)]:
        cols=np.arange(lower//24,upper//24)
        cost=energy[:,cols]+0.001*(24*cols+12-anchor)**2
        jump=cols[:,None]-cols
        penalty=np.where(abs(jump)>1,np.inf,6*jump**2)
        paths=[]
        for j in range(1,len(cost)):
            cand=cost[j-1]+penalty
            paths.append(cand.argmin(1))
            cost[j]+=cand.min(1)
        route=[cost[-1].argmin()]
        for row in reversed(paths):route.append(row[route[-1]])
        seam=np.interp(y,np.arange(90)*24+12,24*cols[route[::-1]]+12)
        band+=(x>blur(seam,(24,0)))
    floor=np.full((H,W),82,dtype='u1')
    # Exclude stable heated masonry before the animated wash.
    delta=exposures.max(0).astype('f')-base
    quiet=blur(delta,6)<12
    floor[quiet]=255
    static=np.where((base>82)&~quiet,1+np.digitize(base,CUTS),0).astype('u1')
    plate=np.where(static>0,len(INK)+len(COBALT)+static-1,plate).astype('u1')
    np.save(out/'plate.npy',plate)
    with (out/'masks').open('wb') as f:
        for a in (floor,static,band):a.tofile(f)
    return choose(out,band)


if __name__=='__main__':
    out=Path(sys.argv[1])
    if sys.argv[2:]==['--surface']:
        plate,base,exposures=surface(out)
        fixed=(base>82)&(blur(exposures.max(0).astype('f')-base,6)>=12)
        np.save(out/'plate.npy',np.where(fixed,len(INK)+len(COBALT)+np.digitize(base,CUTS),plate).astype('u1'))
        sys.exit()
    starts=print_plate(out)
    print('Selected starts',starts,flush=True)
    (out/'starts.json').write_text(json.dumps(starts))
    with (out/'heat.raw').open('rb') as f,(out/'streams').open('wb') as g:
        subprocess.run([out/'current',out/'masks',*map(str,starts)],stdin=f,stdout=g,check=True)
