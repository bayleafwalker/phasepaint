"""One real-camera rate/distortion probe. Supply a local, silent source and scratch directory."""
import argparse
import json
import os
import subprocess as sp
from pathlib import Path
import numpy as np
from adaptive import compile_clip

def ff(*args, data=None):
    return sp.run(['ffmpeg','-nostdin','-v','error',*args],input=data,stdout=sp.PIPE,check=True).stdout

def measure(x,y):
    err=x.astype(np.float32)-y
    # Natural footage is not cyclic. Keep the loop seam out of this comparison.
    return dict(rgb_rmse=round(float(np.mean(err**2)**.5),3),
                change_rmse=round(float(np.mean(np.diff(err,axis=0)**2)**.5),3))

def probe(source,folder,player,w):
    h=w*9//16
    folder.mkdir(parents=True,exist_ok=False)
    grid=f'{w}x{h}'
    raw=ff('-i',source,'-an','-vf',f'fps=10,scale={w}:{h}:flags=area','-frames:v','32',
           '-pix_fmt','rgb24','-f','rawvideo','-')
    x=np.frombuffer(raw,np.uint8).reshape(32,h,w,3)
    blob,stats,y=compile_clip(x,3.2,tile=64 if w==320 else 96)
    (folder/'demo.qfp.gz').write_bytes(blob)
    env=dict(os.environ,PP_PACK_DIR=str(folder.resolve()))
    sp.run([player,'--check'],check=True,env=env)
    for i in range(32):
        t=(i*384+319)//320
        b=sp.check_output([player,'--dump','demo',str(t)],env=env)
        frame=np.frombuffer(b,np.uint8).reshape(720,1720,4)
        l,r=(720-h)//2,(1720-w)//2
        if not np.array_equal(frame[l:l+h,r:r+w,:3],y[i]):
            raise ValueError(f'wrong native frame {i}')
    def encode(crf):
        stream=ff('-f','rawvideo','-pixel_format','rgb24','-video_size',grid,'-framerate','10',
                  '-i','-','-c:v','libx264rgb','-threads','1','-preset','medium','-crf',str(crf),'-f','h264','-',data=raw)
        decoded=ff('-f','h264','-i','-','-pix_fmt','rgb24','-f','rawvideo','-',data=stream)
        return dict(crf=crf,bytes=len(stream),**measure(x,np.frombuffer(decoded,np.uint8).reshape(x.shape)))
    lo,hi=0,51
    trials=[]
    while lo<=hi:
        mid=(lo+hi)//2
        result=encode(mid)
        trials.append(result)
        if result['bytes']>len(blob): lo=mid+1
        else: hi=mid-1
    return dict(grid=grid,mean=measure(x,np.rint(x.mean(0))),adaptive=dict(bytes=len(blob),methods=stats['methods'],**measure(x,y)),
                h264_crf23=encode(23),h264_near_size=min(trials,key=lambda t:abs(t['bytes']-len(blob))))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('scratch',type=Path)
    p.add_argument('player',type=Path)
    args=p.parse_args()
    for width in (320,640):
        print(json.dumps(probe(args.source,args.scratch/str(width),args.player.resolve(),width)),flush=True)
