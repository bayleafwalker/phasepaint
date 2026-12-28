"""Compile a lighting history into grouped inks and weather-specific day keys."""
from pathlib import Path
import gzip
import json
import sys
import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree
from PIL import Image

H,W = 360,860
TIMES = [0,270,330,360,400,480,720,960,1035,1080,1130,1200]


def fit(samples, count):
    # Train on a fixed subsample, assign every pixel at full spatial resolution.
    centers,_=kmeans2(samples[::7].astype(float),count,iter=14,minit='++',seed=59)
    return cKDTree(centers).query(samples)[1]


def arrive(frames, painted, buckets=5):
    """Split each painted ink by its first half-light crossing after night."""
    light=frames.astype(float) @ [.2126,.7152,.0722]
    rises=light-light[0]
    peak=rises.max(axis=0)
    first=np.argmax(rises>=.5*peak,axis=0)
    # Continuous crossing for pixels that share the same key interval.
    x=np.arange(first.size)
    lo=rises[np.maximum(0,first-1),x]
    elapsed=first-1+(.5*peak-lo)/np.maximum(.001,rises[first,x]-lo)
    elapsed[peak<5]=len(frames)
    out=painted*buckets
    for ink in np.unique(painted):
        idx=np.flatnonzero(painted==ink)
        limits=np.quantile(elapsed[idx],np.arange(1,buckets)/buckets)
        out[idx]+=np.searchsorted(limits,elapsed[idx])
    return out


def means(frames,keys,n):
    count=np.maximum(1,np.bincount(keys,minlength=n))
    return np.stack([np.bincount(keys,weights=c,minlength=n)/count
                     for c in frames.transpose(0,2,1).reshape(-1,len(keys))]).reshape(len(frames),3,n).transpose(0,2,1)


def compile_day(folder,output):
    if json.loads((folder/'times.json').read_text())!=TIMES:
        raise ValueError('unexpected day keys')
    frames=np.stack([np.fromfile(folder/f'{sky}-{minute}.rgba',np.uint8).reshape(H,W,4)[::-1,:,:3]
                     for sky in ('clear','storm','flurry') for minute in TIMES]).reshape(36,-1,3)
    y,x=np.indices((H,W))
    # Protect the painted foreground bank using its actual opacity.
    alpha=np.asarray(Image.open(Path(__file__).parent.parent/'tidebook/pine.webp'))[:,:,3]
    u=((x+.5)*80+2100)/25700
    opaque=(u<1)&(alpha[((y+.5)*alpha.shape[0]/H).astype(int),np.minimum(alpha.shape[1]-1,(u*alpha.shape[1]).astype(int))]>8)
    water=((y>=217)&~opaque).ravel()
    dry=frames[:,~water]
    day=dry[:12]
    noon=day[6]
    history=day.transpose(1,0,2).reshape(len(noon),-1)
    groups=fit(noon,38)
    # Reserve 190 static slots, leaving three independent rows of 22 water inks.
    choices={'noon':fit(noon,190),'arrival':arrive(day[:7],groups),'history':fit(history,190)}
    for name,k in choices.items():
        error=(means(day,k,190)[:,k]-day)**2
        print(name,'day / noon RMSE',round(np.sqrt(error.mean()),2),round(np.sqrt(error[6].mean()),2))
    keys=np.empty(W*H,np.uint8)
    wet=frames[:12,water].transpose(1,0,2).reshape(water.sum(),-1)
    keys[water]=190+fit(wet,22)
    for name,k in choices.items():
        keys[~water]=k
        target=output if name=='history' else output.with_name(name+'-'+output.name)
        write_table(frames,keys,target,groups if name=='arrival' else None,noon)


def write_table(frames,keys,output,groups,noon):
    table=means(frames,keys,212)
    # All siblings share the exact same painted ink at the reference hour.
    if groups is not None:
        table[6,:190]=np.repeat(means(noon[None],groups,38)[0],5,axis=0)
    # An ink used exclusively by the disc can accidentally inherit a
    # single dark cloud. In overcast banks, use a smooth local sky estimate
    # spanning the two unobstructed sides of the fixed limb.
    y,x=np.indices((H,W))
    radius=np.hypot(x+.5-.416*W,y+.5-.299*H)
    inside=(radius<25).ravel()
    sides=((radius>26)&(radius<38)).ravel()
    sizes=np.maximum(1,np.bincount(keys,minlength=212))
    share=np.bincount(keys[inside],minlength=212)/sizes
    ring=frames[12:,sides].mean(axis=1)
    amount=np.clip((share-.05)*2,0,1)
    table[12:]+=amount[None,:,None]*(ring[:,None]-table[12:])
    # Emissive windows retain some of their clear-day colour in rain.
    warm=((table[:12,:,0]-table[:12,:,2]>55)&(table[:12,:,0]>157))
    table[12:24]+=warm[...,None]*(1.-amount[None,:,None])*.32*(table[:12]-table[12:24])
    payload=b'PPD1'+keys.tobytes()+np.rint(table).astype(np.uint8).tobytes()
    output.write_bytes(gzip.compress(payload,compresslevel=9,mtime=0))
    print('bytes',output.stat().st_size)


if __name__=='__main__':
    compile_day(Path(sys.argv[1]),Path(sys.argv[2]))
