"""Frame-exact native Blood viewport tests and paired CPU measurements."""
import argparse
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import random
import re
from statistics import median
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
LIVING = ROOT/'experiments/living'
W,H = 1720,720
LAST = 2**53-1


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def plate(dense):
    # A moving shape passes behind an immobile vertical foreground. A second
    # shape moves in the opposite direction below it. The dense control
    # alternates a full opaque cover with the bare ground every sample.
    n = 2 if dense else 16
    words = [0x3142464c,W,H,144,1,1 if dense else 3,0,0xff122039,n,1,0]
    def layer(color, poses, fixed=False):
        words.extend([color,64 if fixed else 0,len(poses)])
        first = len(words)
        words.extend([0]*(len(poses)+1))
        for i,(x,y,w,h) in enumerate(poses):
            words[first+i] = len(words)
            for line in range(y,y+h):
                a = line*W+x
                words.extend([a,a+w])
        words[first+len(poses)] = len(words)
    if dense:
        layer(0xff97e8c1,[(0,0,W,H),(0,0,0,0)])
    else:
        layer(0xffde892d,[(530+12*i,219,75,53) for i in range(n)])
        layer(0xff96cbe8,[(690-12*i,288,75,15) for i in range(n)])
        layer(0xff281942,[(644,193,23,145)],True)
    return gzip.compress(struct.pack('<%dI'%len(words),*words),mtime=0)


def invoke(binary, pack, w, h, seq, mode='check', count=None, tail=b''):
    data = b''.join(struct.pack('<QII',*p) for p in seq)+tail
    return subprocess.run([binary,'demo',str(w),str(h),str(len(seq) if count is None else count),mode],
                          input=data,capture_output=True,timeout=90,env=pack)


def measurements(proc, n):
    check(proc.returncode==0, proc.stderr[-250:])
    rows = re.findall(rb'^view (\d+) (\d+) (\d+) (\d+)$',proc.stderr,re.M)
    check(len(rows)==n,'Incomplete timing record')
    return [tuple(map(int,row)) for row in rows]


def compare(args,pack,w,h,seq):
    result = invoke(args.viewport,pack,w,h,seq,"ring")
    timings = measurements(result,len(seq))
    check(len(result.stdout)==len(seq)*(w*h*4+12),'Wrong viewport length')
    check(timings[0][3]==w*h,'Initial frame missing')
    for index,(tick,x,y) in enumerate(seq):
        ref = subprocess.check_output([args.player,'--seek','demo',str(tick)],env=pack,timeout=30)
        check(len(ref)==4*W*H,'Expected full plate')
        frame = b''.join(ref[4*(r*W+x):4*(r*W+x+w)] for r in range(y,y+h))
        start = index*(4*w*h+12)
        col,row,count = struct.unpack_from('<III',result.stdout,start)
        check(col<w and row<h and count==timings[index][3],'Invalid ring packet')
        rows = []
        for j in range(h):
            left = start+12+((row+j)%h)*w*4
            chunk = result.stdout[left:left+w*4]
            rows.append(chunk[4*col:]+chunk[:4*col])
        check(frame==b''.join(rows),f'Fresh seek differs at {tick} ({x},{y})')


def controls(args,packs):
    positions = [0,1,0,383,384,287,288,2**32+7,LAST,LAST,0]
    verified = 0
    for name,pack in packs.items():
        w,h = (97,49) if name=='ferry' else (343,179)
        maxx,maxy = (160-w,80-h) if name=='ferry' else (W-w,H-h)
        moves = [(0,0),(1,1),(0,0),(maxx,maxy),(maxx-1,maxy-1),
                 (maxx,0),(0,maxy),(31,23),(33,25),(32,24),(0,0)]
        compare(args,pack,w,h,[(t,x,y) for t,(x,y) in zip(positions,moves)])
        verified += len(positions)
    # Longer walks wrap the ring many times in both directions. The
    # foreground occludes the two small moving layers partway through.
    walk = [(i,440+wave(i*23,227),137+wave(i*13,91)) for i in range(24)]
    compare(args,packs['sparse'],237,175,walk)
    verified += len(walk)
    for mode in ['inject','stale']:
        result = invoke(args.viewport,packs['sparse'],400,200,[(0,460,160),(1,461,160)],mode)
        check(result.returncode==1 and b'mismatch 1 ' in result.stderr,mode+' was undetected')
    invalid = [(0,1,[(0,0,0)],{}),(1,0,[(0,0,0)],{}),(161,1,[(0,0,0)],{}),
               (1,1,[(0,0,0),(0,0,80)],{}),(1,1,[(0,160,0)],{}),(1,1,[(LAST+1,0,0)],{}),
               (1,1,[],{}),(1,1,[],{'count':65537}),(1,1,[(0,0,0)],{'count':2}),
               (1,1,[(0,0,0)],{'tail':b'x'}),(1,1,[(0,0,0)],{'mode':'unknown'})]
    for w,h,seq,kwargs in invalid:
        bad = invoke(args.viewport,packs['ferry'],w,h,seq,**kwargs)
        check(bad.returncode==2 and not bad.stdout,'Malformed request accepted or partially drawn')
    rng = random.Random(7104)
    fuzz = 0
    for w,h in [(1,1),(31,24),(32,25),(33,23),(111,73),(1720,1),(1,720),(1720,720),(959,519)]:
        seq = []
        x=y=0
        for i in range(56):
            def move(old,limit):
                if i%11==0:
                    return rng.randrange(limit+1)
                return max(0,min(limit,old+rng.randint(-6,6)))
            x,y = move(x,W-w),move(y,H-h)
            seq.append((rng.choice([0,1,2,383,384,LAST,i]),x,y))
        r = invoke(args.viewport,packs['demo'],w,h,seq,'bench')
        measurements(r,len(seq))
        fuzz += len(seq)
    return dict(freshSeeks=verified,randomFrames=fuzz,malformed=len(invalid),injected=2)


def wave(i,span):
    return span-abs(i%(2*span)-span)


def bench(args,packs):
    w,h = 960,540
    cases = [('stationary','demo',False,False),('pan','demo',False,True),
             ('sparse','sparse',True,True),('demo','demo',True,True),
             ('dense','dense',True,True),('jump','demo',False,True)]
    output = {name:[] for name,*_ in cases}
    for trial in range(5):
        for name,scene,moving,pan in (reversed(cases) if trial%2 else cases):
            seq = []
            for i in range(208):
                x,y = (180+wave(i,135),wave(i,83)) if pan else (180,0)
                if name=='jump':
                    x,y = (W-w,H-h) if i%2 else (0,0)
                seq.append((i if moving else 71,x,y))
            result = invoke(args.viewport,packs[scene],w,h,seq,'bench')
            rows = measurements(result,len(seq))[16:]
            draw,full,ring,copied = zip(*rows)
            if name in ('dense','jump'):
                check(all(p==w*h for p in copied),'Dense fallback missed')
            if name=='stationary':
                check(not any(copied),'Unexpected writes while held')
            if name=='pan':
                check(all(p==w+h-1 for p in copied),'Double-painted diagonal step')
            check(all(0<=p<=w*h for p in copied),'Out of bounds')
            output[name].append(dict(drawNs=median(draw),fullNs=median(full),ringNs=median(ring),
                                     pairedNs=median(a-b for a,b in zip(full,ring)),
                                     copied=sum(copied),fullFrames=copied.count(w*h)))
    return output


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('viewport',type=Path)
    parser.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    parser.add_argument('--bench',action='store_true')
    args = parser.parse_args()
    args.viewport = args.viewport.resolve()
    with tempfile.TemporaryDirectory() as work:
        packs = {}
        for name,blob in [('demo',(ROOT/'blood-native/packs/demo.qfp.gz').read_bytes()),
                          ('mole',(LIVING/'lifeblood/packs/north-mole.qfp.gz').read_bytes()),
                          ('ferry',(LIVING/'ferry/last-ferry.qfp.gz').read_bytes()),
                          ('sparse',plate(False)),('dense',plate(True))]:
            folder = Path(work)/name
            folder.mkdir()
            (folder/'demo.qfp.gz').write_bytes(blob)
            packs[name] = dict(os.environ,PP_PACK_DIR=str(folder),PP_EVENT_LOG='')
        report = dict(sha256=sha256(args.viewport.read_bytes()).hexdigest(),checks=controls(args,packs))
        if args.bench:
            report.update(width=960,height=540,frames=192,trials=bench(args,packs))
        print(json.dumps(report,indent=2))
