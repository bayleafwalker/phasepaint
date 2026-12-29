"""Frame-aligned controls on a complete encoded minute. Scores are not preferences."""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess as sp
from minute import FF,N,PROFILES,inspect,digest


def scores(ssim,xpsnr,count=N):
    structural=[]
    for i,line in enumerate(ssim.splitlines(),1):
        m=re.fullmatch(r'n:(\d+) .* All:([0-9.]+) .*',line)
        if not m or int(m[1])!=i or not 0<=float(m[2])<=1:
            raise ValueError(f'Bad SSIM row {line}')
        structural.append(float(m[2]))
    weighted=[]
    for line in xpsnr.splitlines():
        if not line.strip() or line.startswith('XPSNR average'):continue
        m=re.fullmatch(r'n:\s*(\d+)\s+XPSNR y:\s*(\S+)\s+XPSNR u:\s*(\S+)\s+XPSNR v:\s*(\S+)\s*',line)
        if not m or int(m[1])!=len(weighted)+1:
            raise ValueError(f'Bad XPSNR row {line}')
        row=[float(v) for v in m.groups()[1:]]
        if any(math.isnan(v) or v<0 for v in row):raise ValueError('Invalid XPSNR')
        weighted.append(row)
    if len(structural)!=count or len(weighted)!=count:
        raise ValueError(f'Incomplete comparison {len(structural)}, {len(weighted)}')
    def extended(v):
        return round(v,4) if math.isfinite(v) else 'inf'
    luminance=[r[0] for r in weighted]
    return dict(frames=count,mean_ssim=sum(structural)/count,worst_ssim=min(structural),
                worst_ssim_frame=structural.index(min(structural)),seam_ssim=[structural[-1],structural[0]],
                median_xpsnr_db=[extended(sorted(col)[count//2]) for col in zip(*weighted)],
                p05_y_db=extended(sorted(luminance)[count//20]),worst_y_frame=luminance.index(min(luminance)))


def compare(dst,codec,crf):
    label=f'{codec}-{crf}'
    path=dst/(label+'.'+PROFILES[codec][0])
    master=dst/'reference.mp4'
    meta=json.loads(path.with_suffix('.json').read_text())
    if meta['media']!=inspect(path,codec) or digest(master)!=meta['inputs']['source']:
        raise ValueError('Rendition or reference has changed')
    log=dst/(label+'.score.json')
    if log.exists() and json.loads(log.read_text())['encode']==meta:
        return json.loads(log.read_text())
    graph=('[0:v]settb=1/60,setpts=N,split[a][b];[1:v]settb=1/60,setpts=N,split[c][d];'
           f'[a][c]ssim=shortest=1:repeatlast=0:stats_file={label}.ssim[s];'
           f'[b][d]xpsnr=shortest=1:repeatlast=0:stats_file={label}.xpsnr[x]')
    sp.run(FF+['-threads','3','-i',path.name,'-threads','3','-i',master.name,
               '-filter_complex_threads','3','-filter_complex',graph,
               '-map','[s]','-map','[x]','-f','null','-'],cwd=dst,check=True)
    quality=scores((dst/(label+'.ssim')).read_text(),(dst/(label+'.xpsnr')).read_text())
    result=dict(encode=meta,quality=quality)
    log.write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    print(dst.name,label,quality,flush=True)
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--ready',action='store_true',help='Only score finished encodes')
    args=parser.parse_args()
    for name in ['coalglow','rainlight']:
        for codec,(_,_,levels) in PROFILES.items():
            for crf in levels:
                folder=args.out/name
                if args.ready and not (folder/f'{codec}-{crf}.json').exists():continue
                compare(folder,codec,crf)
