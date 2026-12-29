"""Stratify the forest, trace wet surfaces and retain a map of moving foliage."""
import numpy as np
from scipy.ndimage import gaussian_filter as blur
from pathlib import Path
import sys
from PIL import Image
from waymarks import illuminate
W,H=3840,2160
colors=('080f1c 0d1928 102433 143139 173f44 1e4f4e 296058 407663 628872 8c9f79 b0b989 ded19f f9dfaf ffeeca '
        '191926 292634 383444 52424c 705451 936e5f b98e71 ebbb88 ffe0a2 fff2ce '
        '23364a 324e61 4b6a76 718a87 9aa098 caba96 e4ce9f').split()

def paint(out):
    x=np.arange(W,dtype='f')[None,:]/4
    y=np.arange(H,dtype='f')[:,None]/4
    lo=np.full((H,W),255,'f')
    hi=np.zeros_like(lo)
    avg=np.zeros_like(lo)
    for t in [0,1,2,3,4,5,6,7,12,23,36,49,62,76]:
        shot=np.fromfile(out/f'{t}.rgb','u1').reshape(H,W,3)
        v=shot[:,:,0]*np.float32(.26)+shot[:,:,1]*np.float32(.62)+shot[:,:,2]*np.float32(.12)
        avg+=v
        np.minimum(lo,v,out=lo)
        np.maximum(hi,v,out=hi)
    mean=(avg-lo-hi)/12
    moving=blur(hi-lo,2)
    # Radial airlight breaking through the canopy. Warmer glints on wet gravel.
    halo=np.exp(-((x-556)/145)**2-((y-173)/178)**2)
    pool=np.exp(-((x-510)/134)**2-((y-343)/63)**2)
    v=blur(mean,.95)
    detail=v-blur(mean,6)
    v+=.89*detail+halo*24-14*((x-494)/505)**2
    v+=np.where(((x*4+8*y)%9)<1,3,0)
    leaves=np.digitize(v,[17,23,31,40,52,64,76,88,102,120,139,166,200])
    gravel=np.digitize(v+pool*19,[30,49,67,86,106,122,147,172,196])+14
    water=np.digitize(v+pool*25,[55,78,101,125,155,175])+24
    edge=blur(mean,3)-blur(mean,17)
    green=blur(shot[:,:,1].astype("f")-shot[:,:,0],6)
    width=23+2.25*(y-214)
    bank=abs(x-(565-.51*(y-214)))-width
    path=(bank<45+1.6*edge+3*(6-green))&(green<9+np.clip((y-335)*.10,0,9))&(v>15)
    # Break the pool's edges along the source texture.
    wet=path&(y>245)&(y<398+.55*edge+3*green)&(green>0)&(v+pool*44+edge>77)
    base=np.where(path,gravel,leaves)
    base=np.where(wet,water,base)
    base=np.where((pool*60+v+edge>177)&wet,21+(v>170),base)
    base=np.where((halo+.004*edge>.31)&(v>129),gravel,base).astype('u1')
    np.save(out/'plate.npy',base)
    np.save(out/'canopy.npy',np.where((~path)&(leaves>3)&(y<341),moving,0).astype('u1'))
    # Continuous local detail between ink stops. Preserve dark leaf veins
    # and keep the warm opening visible through the cool reflected sky.
    ramps=np.array([list(bytes.fromhex(c)) for c in colors],'f')
    def glaze(values,stops,inks):
        return np.stack([np.interp(values,stops,col).astype('f') for col in inks.T],axis=-1)
    fine=mean-blur(mean,1.4)
    light=v+.78*fine+.21*(mean-blur(mean,19))
    canopy=glaze(light,[6,19,27,35,46,57,70,83,95,111,129,152,183,224],ramps[:14])
    track=glaze(light+pool*13,[15,40,58,77,96,114,135,159,189,238],ramps[14:24])
    sky=glaze(light+pool*20,[30,67,90,113,139,165,203],ramps[24:])
    def mix(a,b,t):return a+(b-a)*t[:,:,None]
    warmth=blur(path.astype('f'),8)
    sun=np.clip(halo*1.6-.36,0,1)*np.clip((light-95)/55,0,1)
    rgb=mix(canopy,track,np.maximum(warmth,sun))
    # Shallow water picks up the gold along the path's centre line.
    reflection=blur(wet.astype('f'),5)*np.clip((y-235)/60,0,1)
    rgb=mix(rgb,sky,reflection*.87)
    rgb=mix(rgb,track,pool*np.clip((v+edge-85)/89,0,1))
    # Preserve the little ochre leaf on the near side of the puddle.
    ochre=np.clip((shot[:,:,0].astype('f')-shot[:,:,1]-9)/33,0,1)*np.exp(-((x-632)/40)**2-((y-368)/10)**2)
    rgb=mix(rgb,shot.astype('f')*[1.12,1.,.79],ochre)
    rgb=(np.rint(np.clip(rgb,0,255)/3)*3).astype('u1')
    return Image.fromarray(rgb)


def finish(out,under):
    still=illuminate(under.copy())
    still.save(out/'site'/'ground.png',compress_level=7)
    (out/'ground.rgba').write_bytes(still.convert('RGBA').tobytes())
    still.resize((960,540)).save(out/'proof.png')

if __name__=='__main__':
    out=Path(sys.argv[1])
    under=paint(out)
    finish(out,under)
