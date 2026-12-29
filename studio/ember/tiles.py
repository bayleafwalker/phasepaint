"""Write native-resolution exposures as one nine-tile synchronized print."""
import gzip
from pathlib import Path
import numpy as np
import sys
from engrave import W,H,PERIODS,COLORS,FIRE

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'blood-native/transport'))
from lfd import transform

def ink(hex_code): return int.from_bytes(bytes.fromhex(hex_code+'ff'),'little')


def sparks():
    # Specks of ash rise from the three visible pools of coals. A complete
    # turn has no travelling particle discontinuity, even when it wraps.
    rng=np.random.default_rng(413)
    x0=rng.choice([526,1037,2172,2700],32)+rng.normal(size=32)*61
    y0=np.where(x0<1000,1660,np.where(x0<2000,1110,1340))
    offset=rng.random(32)
    rings=rng.integers(1,4,32)
    points=[]
    for i in range(360):
        p=(offset+rings*i/360)%1
        x=np.rint(x0+93*np.sin((offset+p*1.6)*6.283185)+245*p**2).astype(int)
        y=np.rint(y0-1120*(1-(1-p)**1.4)).astype(int)
        light=(np.sin(p*np.pi)**1.6)*(.74+.26*np.sin(23*p+8*offset))
        for a,b,v in zip(x,y,light):
            if v<.4 or b<10:continue
            for j in range(-2,3):
                radius=1+int(v>.65)-abs(j)//2
                points.append((b+j,a-radius,a+radius+1,i))
    return np.array(points)


def emit(path,layers):
    words=[0x3142464c,1280,720,60,len(PERIODS),len(layers),0,ink(COLORS[0])]
    for n,offset in zip(PERIODS,[21,63,109,37,0]):words.extend([n,1,offset])
    payload=[np.array(words,dtype='<u4')]
    cursor=len(words)
    writes=0
    for color,clock,poses in layers:
        start=cursor+4+len(poses)
        ends=start+np.cumsum([len(p) for p in poses])
        payload.append(np.array([ink(color),clock,len(poses),start,*ends],dtype='<u4'))
        payload.extend(poses)
        cursor=ends[-1]
        writes+=sum(int((p[1::2]-p[::2]).sum()) for p in poses)
    print(path.name,'raw',cursor*4,'writes',writes,'layers',len(layers),flush=True)
    if cursor*4>32*1024**2 or writes>64000000 or len(layers)>64:
        raise ValueError('Outside portable program budget')
    path.write_bytes(np.concatenate(payload).tobytes())


def tile(out,i,plate,streams,ash):
    x=i%3*1280
    y=i//3*720
    layers=[]
    for c,color in enumerate(COLORS[1:],start=1):
        region=plate[y:y+720,x:x+1280]
        rows,cols=np.nonzero(np.diff(region==c,axis=1,prepend=False,append=False))
        if len(rows):layers.append((color,64,[np.array(rows*1720+cols,dtype='<u4')]))
    a,b,k=streams.T
    row=a//W-y
    left=a%W
    right=left+(b-a)
    take=(row<720)&(left<x+1280)&(right>x)
    order=np.argsort(k[take],kind='stable')
    keys=k[take][order]
    rows=row[take]*1720
    spans=np.column_stack([rows+np.maximum(left[take],x)-x,
                           rows+np.minimum(right[take],x+1280)-x])[order].astype('<u4')
    for clock,n in enumerate(PERIODS[:4]):
        for j,color in enumerate(FIRE,1):
            edges=np.searchsorted(keys,(clock<<16)+(j<<8)+np.arange(n+1))
            if edges[0]==edges[-1]:continue
            poses=[spans[a:b].ravel() for a,b in zip(edges,edges[1:])]
            layers.append((color,clock,poses))
    rows,lo,hi,t=ash.T
    visible=(rows>=y)&(rows<y+720)&(lo<x+1280)&(hi>x)
    if visible.any():
        pool=[set() for _ in range(360)]
        for r,l,h,pose in ash[visible]:
            pool[pose].update((r-y)*1720+px-x for px in range(max(x,l),min(x+1280,h)))
        poses=[np.array([(p,p+1) for p in sorted(cells)],dtype='<u4').ravel() for cells in pool]
        layers.append(('ffde78',4,poses))
    emit(out/f'{i}.lfb',layers)


if __name__=='__main__':
    out=Path(sys.argv[1])
    plate=np.load(out/'plate.npy')
    streams=np.memmap(out/'streams',mode='r',dtype='<u4').reshape(-1,3)
    ash=sparks()
    for i in range(9):tile(out,i,plate,streams,ash)
    for i in range(9):
        compact=transform((out/f'{i}.lfb').read_bytes())
        (out/f'{i}.lfd.gz').write_bytes(gzip.compress(compact,compresslevel=6,mtime=0))
