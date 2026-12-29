"""Generate anonymous local A/B strips without a second lossy encode."""
import argparse
import hashlib
import json
from pathlib import Path
import random
import re
import shutil
import subprocess as sp
from minute import ROOT,PROFILES,inspect,digest

WIDTH,HEIGHT=480,270
# Every origin is on a 4:2:0 sample boundary. Last pair straddles the wrap.
CASES={
    'rainlight':[('Canopy',2920,250,600),('Puddle',2220,1320,1740),('Forest path',1710,830,3570)],
    'coalglow':[('Chimney',1910,840,600),('Split wood',1030,1330,1740),('Firelight',2440,1020,3570)]
}


def extract(src,case,start,count):
    _,x,y,_=case
    crop=f'crop={WIDTH}:{HEIGHT}:{x}:{y}'
    args=['ffmpeg','-hide_banner','-nostdin','-threads','3','-filter_threads','2']
    end=['-an','-frames:v',str(count),'-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','-']
    if src.is_dir():
        args+=['-v','error','-f','rawvideo','-pix_fmt','rgba','-video_size','3840x2160','-framerate','60',
               '-i','pipe:0','-vf',crop]
        with sp.Popen([ROOT/'sdk/tiles/render',src,str(start),str(count)],stdout=sp.PIPE) as producer:
            pixels=sp.check_output(args+end,stdin=producer.stdout)
            if producer.wait():raise ValueError('Native render interrupted')
    else:
        vf=crop+',scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic,format=rgba,showinfo'
        args+=['-copyts','-ss',str(max(0,start/60-.002)),'-i',src,'-vf',vf]
        proc=sp.run(args+end,capture_output=True,check=True)
        pts=[float(t) for t in re.findall(rb'pts_time:([0-9.]+)',proc.stderr)]
        if len(pts)<count or any(abs(t-(i+start)/60)>.00051 for i,t in enumerate(pts[:count])):
            raise ValueError(f'Bad crop alignment {src} {pts[:3]} at {start}')
        pixels=proc.stdout
    if len(pixels)!=WIDTH*HEIGHT*count*4:raise ValueError('Incomplete RGBA strip')
    return pixels


def strip(src,case):
    start=case[-1]
    count=min(60,3600-start)
    return extract(src,case,start,count)+(extract(src,case,0,60-count) if count<60 else b'')


def build(coverage,source,seed,ready=False,destination=None):
    out=destination or source
    key=out/'pair-key.json'
    public=out/'pairs'
    if public.exists() or key.exists():raise ValueError('Choose a fresh review directory')
    rng=random.Random(seed)
    tasks=[]
    for name,cases in CASES.items():
        master=source/name/'reference.mp4'
        if ready and not master.exists():continue
        master_log=json.loads(master.with_suffix('.json').read_text())
        if master_log['media']!=inspect(master,'h264') or master_log['inputs']['edition']!=digest(coverage/name/'edition.pt'):
            raise ValueError('Mismatched master')
        for codec,(ext,_,levels) in PROFILES.items():
            for level in levels:
                path=source/name/f'{codec}-{level}.{ext}'
                if ready and not path.with_suffix('.json').exists():continue
                meta=json.loads(path.with_suffix('.json').read_text())
                if meta['inputs']['source']!=digest(master) or meta['media']!=inspect(path,codec):
                    raise ValueError('Mixed candidate')
                for i,case in enumerate(cases):
                    tasks.append((name,case,path))
        # Include conversion-only controls and identical-source trials.
        tasks.extend([(name,cases[0],master),(name,cases[1],None)])
    if not tasks:raise ValueError('No valid controls')
    rng.shuffle(tasks)
    public.mkdir(parents=True)
    shutil.copyfile(Path(__file__).with_name('pairs.html'),public/'index.html')
    cases=[]
    answers=[]
    for name in CASES:
        shutil.copyfile(coverage/name/'site/CREDIT.txt',public/(name+'.txt'))
    for i,(name,case,path) in enumerate(tasks):
        raw=out/(name+'-'+case[0].replace(' ','-')+'.rgba')
        if not raw.exists():raw.write_bytes(strip(coverage/name,case))
        other=strip(path,case) if path else raw.read_bytes()
        original=rng.randrange(2)
        for side in range(2):
            dest=public/f'{i}-{side}.rgba'
            if side==original:dest.hardlink_to(raw)
            else:dest.write_bytes(other)
        cases.append(case[0])
        answers.append(dict(index=i,case=case,painting=name,original=original,
            candidate=path.name if path else 'identical',source_hash=digest(raw),
            candidate_hash=hashlib.sha256(other).hexdigest()))
    run=hashlib.sha256(json.dumps(answers,sort_keys=True).encode()).hexdigest()[:16]
    key.write_text(json.dumps(dict(run=run,seed=seed,answers=answers),indent=2)+'\n')
    (public/'plan.json').write_text(json.dumps(dict(run=run,cases=cases))+'\n')
    print(run,len(tasks),'trials')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('coverage',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--seed',type=int,required=True)
    p.add_argument('--ready',action='store_true')
    p.add_argument('--destination',type=Path)
    args=p.parse_args()
    build(args.coverage,args.out,args.seed,args.ready,args.destination)
