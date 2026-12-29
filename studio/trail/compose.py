"""Cut global, ordered exposures into synchronized Lifeblood plates."""
import gzip,sys
from pathlib import Path
import numpy as np
from plate import colors,W,H
import rain,lanterns
from waymarks import exposed

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'blood-native/transport'))
from lfd import transform
periods=[180,240,300,3600]+[144,180,200,225,240,300,360,400,450,600,720,900,1200,1800,3600,150]+[120,144,225,400]

def glints(base,moving):
    # A gust lights successive wet leaf edges. Sample only changing contours.
    y,x=np.nonzero((moving>9)&(base>=4)&(base<11)&(base>np.roll(base,1,axis=1)))
    rng=np.random.default_rng(819)
    if not len(y):return
    idx=rng.choice(len(y),min(len(y),115000),replace=False,p=moving[y,x]/moving[y,x].sum())
    idx=idx[exposed(y[idx],x[idx])]
    y,x=y[idx],x[idx]
    # Group neighbouring contours into irregular boughs, never tile rows.
    branch=(np.floor(x/192+np.sin(y/81)*.43)+7*np.floor(y/166+.37*np.sin(x/112)))%16
    for group in range(16):
        for low,high in [(4,7),(7,11)]:
            use=(branch==group)&(base[y,x]>=low)&(base[y,x]<high)
            a,b=y[use],x[use]
            phase=(b/1500+.11*np.sin(a/97)+.04*np.sin(b/67)+rng.normal(0,.026,len(a)))%1
            poses=[]
            for i in range(120):
                t=(phase-i/120)%1
                keep=t<.115
                u=b[keep]
                size=1+(np.sin(np.pi*t[keep]/.115)*2).astype(int)
                poses.append(merge(a[keep],np.maximum(0,u-size),u+1))
            yield colors[high-1],4+group,poses
    # Short glints follow four reflected currents over the submerged gravel.
    a,b=np.nonzero((base>=25)&(base<=30)&(np.roll(base,1,axis=0)!=base))
    pick=rng.choice(len(a),min(17000,len(a)),replace=False)
    pick=pick[exposed(a[pick],b[pick])]
    for k,color in enumerate(['698183','a19e84','c4b897','efce93']):
        j=pick[k::4]
        r,c=a[j],b[j]
        phase=(r/163+np.sin(c/122)*.13+rng.random(len(r))*.25)%1
        poses=[]
        for i in range(120):
            t=(phase-i/120)%1
            lit=t<.12
            w=np.rint((2+k*.5)*np.sin(np.pi*t[lit]/.12)).astype(int)
            poses.append(merge(r[lit],np.maximum(0,c[lit]-w),np.minimum(W,c[lit]+w+1)))
        yield color,20+k,poses

def merge(y,a,b):
    # Union touching runs, including nested and overlapping glints.
    lo=y*W+a
    order=np.argsort(lo)
    lo=lo[order]
    hi=np.maximum.accumulate((y*W+b)[order])
    if not len(lo):return np.empty((0,3),'i4')
    start=np.r_[True,(lo[1:]>hi[:-1])|(y[order][1:]!=y[order][:-1])]
    rows=lo[start]//W
    return np.column_stack((rows,lo[start]%W,hi[np.r_[start[1:],True]]-rows*W)).astype('i4')

def ink(c):return int.from_bytes(bytes.fromhex(c+'ff'),'little')

def make(out):
    base=np.load(out/'plate.npy')
    strokes=[*glints(base,np.load(out/'canopy.npy')),*lanterns.layers(),*rain.layers()]
    for color,slot,poses in strokes:
        for pose in poses:
            a,l,r=pose.T
            if np.any((a<0)|(a>=H)|(l<0)|(r>W)|(l>=r)) or np.any(a[1:]*W+l[1:]<a[:-1]*W+r[:-1]):
                raise ValueError(f'Bad global strokes for {color} on {slot}')
    for i in range(9):
        x=i%3*1280
        y=i//3*720
        layers=[]
        for c,slot,poses in strokes:
            local=[]
            for pose in poses:
                row,l,r=pose.T
                take=(row>=y)&(row<y+720)&(l<x+1280)&(r>x)
                k=(row[take]-y)*1720
                a=k+np.maximum(0,l[take]-x)
                b=k+np.minimum(1280,r[take]-x)
                local.append(np.column_stack([a,b]).astype('<u4').ravel())
            if any(map(len,local)):layers.append((c,slot,local))
        head=[0x3142464c,1280,720,60,len(periods),len(layers),0,ink(colors[0])]
        for n in periods:head.extend([n,1,0])
        chunks=[np.array(head,'<u4')]
        cursor=len(head)
        for c,slot,poses in layers:
            begin=cursor+4+len(poses)
            ends=begin+np.cumsum([len(p) for p in poses])
            chunks.append(np.array([ink(c),slot,len(poses),begin,*ends],'<u4'))
            chunks.extend(poses)
            cursor=ends[-1]
        if len(layers)>64 or cursor*4>32*1024**2:raise ValueError('Tile outside profile')
        raw=np.concatenate(chunks).tobytes()
        (out/f'{i}.lfb').write_bytes(raw)
        print(i,len(layers),len(raw),flush=True)
        (out/f'{i}.lfd.gz').write_bytes(gzip.compress(transform(raw),compresslevel=6,mtime=0))

if __name__=='__main__':make(Path(sys.argv[1]))
