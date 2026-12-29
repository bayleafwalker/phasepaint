"""Decode every packet through hardware and software and compare NV12 output."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess as sp
import time
from minute import FF,N,PROFILES,digest,inspect


def decode(path,hardware,count=N):
    # A fallback to software cannot supply a hardware frame to hwdownload.
    source=['-hwaccel','cuda','-hwaccel_output_format','cuda'] if hardware else ['-hwaccel','none']
    filters='hwdownload,format=nv12' if hardware else 'format=nv12'
    args=FF+['-xerror','-threads','4','-filter_threads','2',*source,'-i',path,'-an','-vf',filters,
             '-fps_mode','passthrough','-frames:v',str(count),'-f','framemd5','-']
    begin=time.monotonic()
    raw=sp.check_output(args,text=True)
    elapsed=time.monotonic()-begin
    hashes=[]
    for line in raw.splitlines():
        if line.startswith('#'):continue
        row=[s.strip() for s in line.split(',')]
        if len(row)!=6 or int(row[4])!=3840*2160*3//2 or len(row[5])!=32:
            raise ValueError(f'Bad decoded frame {row}')
        hashes.append(row[5])
    if len(hashes)!=count:raise ValueError(f'Expected {count}, received {len(hashes)}')
    return hashes,round(elapsed,3)


def verify(path,codec):
    media=inspect(path,codec)
    if json.loads(path.with_suffix('.json').read_text())['media']!=media:raise ValueError('Different media')
    gpu,gt=decode(path,True)
    cpu,ct=decode(path,False)
    mismatches=[i for i,(a,b) in enumerate(zip(cpu,gpu)) if a!=b]
    result=dict(media=media['sha256'],device=sp.check_output(['nvidia-smi','--query-gpu=name,driver_version',
                    '--format=csv,noheader'],text=True).strip(),frames=len(gpu),
                mismatches=len(mismatches),first_mismatch=mismatches[:1],
                cuda_seconds_with_download_and_md5=gt,software_seconds_with_conversion_and_md5=ct,
                decoded=hashlib.sha256(''.join(gpu).encode()).hexdigest())
    path.with_suffix('.decode.json').write_text(json.dumps(result,indent=2)+'\n')
    print(path,result,flush=True)
    if mismatches:raise ValueError('Decoder output differs')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--ready',action='store_true')
    args=parser.parse_args()
    for codec,(ext,_,levels) in PROFILES.items():
        for name in ['coalglow','rainlight']:
            for crf in levels:
                path=args.out/name/f'{codec}-{crf}.{ext}'
                if args.ready and not path.with_suffix('.json').exists():continue
                report=path.with_suffix('.decode.json')
                if report.exists():
                    row=json.loads(report.read_text())
                    if row['media']==digest(path) and row['frames']==N and not row['mismatches']:continue
                verify(path,codec)
