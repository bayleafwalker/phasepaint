"""Cut global, ordered exposures into synchronized Lifeblood plates."""
import gzip,sys
from pathlib import Path
import numpy as np
from plate import colors,W,H
import rain,lanterns

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'blood-native/transport'))
from lfd import transform
periods=[180,240,300,3600,450,600]

def glints(base,moving):
    # A gust lights successive wet leaf edges. Sample only changing contours.
    y,x=np.nonzero((moving>9)&(base>=4)&(base<11)&(base>np.roll(base,1,axis=1)))
    rng=np.random.default_rng(819)
    if not len(y):return
    idx=rng.choice(len(y),min(len(y),28000),replace=False,p=moving[y,x]/moving[y,x].sum())
    y,x=y[idx],x[idx]
    for slot in (4,5):
        group=((x//161+y//139)%2==slot-4)
        for low,high in [(4,6),(6,8),(8,11)]:
            use=group&(base[y,x]>=low)&(base[y,x]<high)
            a,b=y[use],x[use]
            phase=(b/1500+.11*np.sin(a/97)+.04*np.sin(b/67)+rng.normal(0,.026,len(a)))%1
            poses=[]
            for i in range(90):
                t=(phase-i/90)%1
                keep=t<.18
                u=b[keep]
                size=1+(np.sin(np.pi*t[keep]/.18)*2).astype(int)
                spans=np.column_stack([a[keep],np.maximum(0,u-size),u+1])
                order=np.lexsort((spans[:,1],spans[:,0]))
                merged=[]
                for row,l,r in spans[order]:
                    if merged and merged[-1][0]==row and merged[-1][2]>=l:
                        merged[-1][2]=max(merged[-1][2],r)
                    else:merged.append([row,l,r])
                poses.append(np.array(merged,dtype='i4').reshape(-1,3))
            yield colors[high],slot,poses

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
        rect=base[y:y+720,x:x+1280]
        for j,c in enumerate(colors[1:],1):
            rows,cols=np.nonzero(np.diff(rect==j,axis=1,prepend=False,append=False))
            if len(rows):layers.append((c,64,[(rows*1720+cols).astype('<u4')]))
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
