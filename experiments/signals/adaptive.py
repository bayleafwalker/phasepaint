"""Choose regional motion representations offline, emitting standard QFP2."""
import argparse
from collections import Counter
import gzip
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

import numpy as np
from convert import W, H, T, fit, dictionary, rgba, RESOLUTIONS


def check(ok, why):
    if not ok:
        raise ValueError(why)


def mse(x):
    return float(np.mean(x*x, dtype=np.float64))


def metrics(error):
    return dict(rmse=math.sqrt(mse(error)), delta_rmse=math.sqrt(mse(error-np.roll(error, 1, axis=0))))


def unique(x):
    rows = np.ascontiguousarray(x).reshape(len(x), -1)
    raw, ids = np.unique(rows.view(f'V{rows.shape[1]}').ravel(), return_inverse=True)
    return raw.view(np.uint8).reshape(-1, *x.shape[1:]), ids.ravel()


def low_rank(x, budget):
    # Joint RGB trajectories, centred across pixels. Quantise the two leading
    # scores with farthest-first Lloyd clustering, then bake into colour banks.
    a = x.reshape(len(x), -1).astype(np.float32)
    center = a.mean(0)
    a -= center
    basis = np.linalg.eigh(a.T@a)[1][:, -2:]
    points = a@basis
    d = np.full(len(a), np.inf)
    seeds = []
    for _ in range(budget):
        v = points[d.argmax()]
        seeds.append(v)
        d = np.minimum(d, ((points-v)**2).sum(1))
        if not d.any():
            break
    centers = np.stack(seeds)
    for _ in range(5):
        ids = (np.square(centers).sum(1)-2*(points@centers.T)).argmin(1)
        for k in np.unique(ids):
            centers[k] = points[ids == k].mean(0)
    colors = np.clip(np.rint(center+centers@basis.T), 0, 255).astype(np.uint8)
    # Quantisation and clipping change the templates from the floating-point
    # PCA centroids. Reassign against the actual byte curves that the packer
    # will store, so every ID picks its lowest-error serialized template.
    templates = colors.reshape(len(colors), -1).astype(np.float32)
    source = x.reshape(len(x), -1).astype(np.float32)
    norms = np.square(templates).sum(1)
    for start in range(0, len(source), 512):
        batch = source[start:start+512]
        ids[start:start+len(batch)] = (norms[None, :] - 2*(batch@templates.T)).argmin(1)
    return ids, colors.reshape(-1, x.shape[1], 3)


def translate(frames):
    # Maximise circular RGB correlation with the first pose. The motion is
    # confined to this tile, with wrap split into safe source spans.
    n, h, w, _ = frames.shape
    f = np.fft.rfft2(frames.astype(np.float32), axes=(1, 2))
    corr = np.fft.irfft2((f[0]*f.conj()).sum(-1), s=(h,w), axes=(1,2))
    dy, dx = np.divmod(corr.reshape(n, -1).argmax(1), w)
    y = (np.arange(h)[None, :, None] + dy[:, None, None]) % h
    x = (np.arange(w)[None, None, :] + dx[:, None, None]) % w
    return frames[0,y,x], dy, dx


def spans(h, w, dy, dx):
    edges = np.unique(np.r_[0, w-dx, w])
    for y in range(h):
        vertical = ((y+dy)%h-y)*W
        for l, r in zip(edges, edges[1:]):
            yield y, int(l), int(r-l), (vertical+(l+dx)%w-l).astype('<i4')


def choose(frames, cap, curves, penalty, phases=16, bank_limit=256, *, report_candidates=False, collect=None):
    n, h, w, _ = frames.shape
    data = frames.transpose(1,2,0,3).reshape(-1,n,3)
    still = data.mean(1).round().astype(np.uint8)
    varying = (data != data[:, :1]).any((1,2))
    rows = data[varying]
    best = None
    candidates = []

    def offer(method, predicted, stream, payload):
        nonlocal best
        cost = len(zlib.compress(stream, 3))
        if collect is not None:
            collect(method, predicted, payload)
        err = predicted.astype(np.float32)-frames
        score = mse(err)+0.25*mse(err-np.roll(err, 1, axis=0))+penalty*cost/(h*w)
        if report_candidates:
            candidates.append(dict(method=method, bytes=cost,
                                   rmse=math.sqrt(mse(err)),
                                   delta_rmse=math.sqrt(mse(err-np.roll(err, 1, axis=0)))))
        if best is None or score < best[0]:
            best = score, method, predicted, payload, cost

    def palette(method, ids, colors, rotate=False):
        choices = dictionary(colors,16) if rotate else colors
        plate = still.copy()
        match = choices[ids]
        same = still[varying, None].astype(np.float32)
        active = (ids>=0) & (((match.astype(np.float32)-rows)**2).sum((1,2)) < ((same-rows)**2).sum((1,2)))
        if not active.any():
            return
        addresses = np.flatnonzero(varying)[active]
        keys = ids[active]
        out = np.broadcast_to(still[:,None], data.shape).copy()
        out[addresses] = match[active]
        plate[addresses] = 0
        stream = (plate.tobytes()+np.diff(addresses,prepend=0).astype('<u4').tobytes()+
                  keys.astype('<u2').tobytes()+colors.tobytes())
        offer(method, out.transpose(1,0,2).reshape(frames.shape), stream,
              (plate, addresses, keys, colors))

    fixed = np.broadcast_to(still.reshape(h,w,3), frames.shape)
    offer('still', fixed, still.tobytes(), None)
    if not len(rows):
        return (best, candidates) if report_candidates else best
    colors, ids = unique(rows)
    if len(colors) <= cap:
        palette('exact', ids, colors)
    if len(colors)>1:
        _, ids, colors = fit(rows, curves)
        # Re-evaluate the best palette assignment against the original plate.
        palette('cycle', ids, colors, True)
        if phases > 16:
            _, fine, rotated = fit(rows, curves, phases=phases)
            if len(rotated) <= bank_limit:
                palette('fine', fine, rotated, True)
    if len(rows)>1:
        ids, colors = low_rank(rows, min(cap, curves*2))
        palette('rank2', ids, colors)
    moved, dy, dx = translate(frames)
    # Each row splits into at most two spans at the horizontal wrap, so a
    # diagonal translation does not create the Cartesian product of its x/y
    # offsets. Let the encoded distinct paths and native limit decide instead.
    if dx.any() or dy.any():
        # Count each distinct trajectory once, even across many rows.
        paths = {}
        runs = bytearray()
        for y, l, width, path in spans(h,w,dy,dx):
            idx = paths.setdefault(path.tobytes(), len(paths))
            runs.extend(struct.pack('<III', y*W+l, width, idx))
        offer('motion', moved, frames[0].tobytes()+b''.join(paths)+runs, (dy,dx))
    return (best, candidates) if report_candidates else best


def words(*v):
    return struct.pack('<'+'I'*len(v), *v)


def compile_clip(frames, seconds, tile=64, curves=16, penalty=1.0, phases=16, *, selections=None):
    check(frames.dtype==np.uint8 and frames.ndim==4, 'expected uint8 frames')
    n,h,w,c = frames.shape
    validate(n,h,w,seconds,tile,curves,penalty)
    check(phases in RESOLUTIONS and n%phases==0 and phases*curves<=16384, "invalid phase resolution or dictionary size")
    check(c==3,'expected RGB')
    repeats = min(T//n, max(1, round(32/seconds)))
    clock = (np.arange(T)*repeats%T)*n//T
    top,left = (H-h)//2, (W-w)//2
    canvas = np.zeros((H,W,3), np.uint8)
    out = np.empty_like(frames)
    pages = next(p for p in (1,2,4,8,16) if 24*p>=n)
    regions = math.ceil(w/tile)*math.ceil(h/tile)
    cap = min(4096//pages, (62*4096//pages)//regions)
    curves = min(curves, (62*256)//regions)
    check(regions<=4096 and cap>0 and curves>0, 'too many regions')
    tiles = []
    blocks, runs, paths = [], [], {}
    groups = {}
    for y in range(0,h,tile):
        for x in range(0,w,tile):
            region = frames[:,y:y+tile,x:x+tile]
            _,rh,rw,_ = region.shape
            if selections is None:
                local_clock = clock
                _,method,predicted,payload,cost = choose(region,cap,curves,penalty,phases,min(256,62*256//regions))
            else:
                method,predicted,payload,cost,order = selections[x,y]
                local_clock = order[clock]
            out[:,y:y+rh,x:x+rw] = predicted
            ty,tx = y+top,x+left
            plate = canvas[ty:ty+rh,tx:tx+rw]
            plate[:] = predicted[0]
            if method == 'motion':
                if selections is not None:
                    plate[:] = payload[2]
                    payload = payload[:2]
                for row,col,count,path in spans(rh,rw,*payload):
                    idx = paths.setdefault(path[local_clock].tobytes(),len(paths))
                    runs.append(((ty+row)*W+tx+col,count,idx))
            elif method != 'still':
                base, active, keys, colors = payload
                plate[:] = base.reshape(rh,rw,3)
                ry,rx = np.divmod(active,rw)
                offsets = (ty+ry)*W+tx+rx
                if method in ('cycle','fine'):
                    banks = n//16
                    ramps = colors.reshape(-1,16,banks,3).transpose(2,0,1,3)
                    steps = local_clock%banks*16+local_clock//banks
                    width = len(colors)*16
                else:
                    banks = math.ceil(n/pages)
                    cells = 16//pages
                    width = math.ceil(len(colors)/cells)*16
                    ramps = np.zeros((banks,width,3),np.uint8)
                    cols = np.arange(len(colors))//cells*16+np.arange(len(colors))%cells
                    keys = cols[keys]
                    for i in range(n):
                        ramps[i%banks,cols+i//banks*cells] = colors[:,i]
                    steps = local_clock%banks*16+local_clock//banks*cells
                # Regions with a common clock share a native track. Bank
                # widths are multiples of 16, preserving phase-local rotation.
                signature = banks,steps.astype('<u4').tobytes()
                batch = groups.setdefault(signature,[])
                if not batch or batch[-1][0]+width>4096:
                    batch.append([0,[]])
                bias,parts = batch[-1]
                parts.append((offsets,keys+bias,ramps.reshape(banks,width,3)))
                batch[-1][0] += width
            tiles.append(dict(x=x,y=y,w=rw,h=rh,method=method,estimated_bytes=cost))
    tracks = sum(map(len,groups.values()))
    for (banks,steps),batch in groups.items():
        for width,parts in batch:
            pixels,ids,colors = zip(*parts)
            offsets = np.concatenate(pixels)
            order = offsets.argsort()
            keys = np.concatenate(ids)[order]
            ramps = np.concatenate(colors,axis=1)
            blocks.extend([(0,words(len(keys),width,banks)),
                (5,np.diff(offsets[order],prepend=0).astype('<u4').tobytes()),
                (2,keys.astype('<u2').tobytes()),(0,rgba(ramps)+steps)])
    check(tracks<=64 and len(paths)<=4096, 'native track or path limit exceeded, increase tile size')
    tail = bytes(4*T)
    if paths:
        tail += words(0x5446494c,len(paths),len(runs))+b''.join(paths)+np.asarray(runs,dtype='<u4').tobytes()
    blocks = [(0,b'QFP1'+words(W,H,T,tracks,0)+rgba(canvas)),*blocks,(0,tail)]
    blob = bytearray(b'QFP2'+words(len(blocks)))
    size = 0
    for kind,body in blocks:
        length = len(body)//(2 if kind==2 else 4)
        size += length*4
        check(size<=32<<20, 'native pack too large')
        blob.extend(words(kind,length)+body)
    blob = gzip.compress(blob,compresslevel=6,mtime=0)
    stats = dict(**metrics(frames.astype(np.float32)-out),bytes=len(blob),tracks=tracks,
                 paths=len(paths),runs=len(runs),repeats=repeats,methods=Counter(t['method'] for t in tiles),tiles=tiles)
    return blob,stats,out


def validate(n,h,w,seconds,tile,curves,penalty):
    check(16<=n<=T and n%16==0 and 1<=h<=H and 1<=w<=W and n*w*h<=32000000,'bad frame grid or volume')
    check(8<=tile<=256 and 1<=curves<=256 and math.isfinite(seconds) and 0.001<=seconds<=3600
          and math.isfinite(penalty) and penalty>=0,'bad tile, curves, duration or penalty')


def verify(player,blob,out,repeats):
    n,h,w,_ = out.shape
    y,x = (H-h)//2,(W-w)//2
    expected = np.zeros((H,W,4), np.uint8)
    expected[:,:,3] = 255
    clock = (np.arange(T)*repeats%T)*n//T
    ticks = np.array([np.flatnonzero(clock==i)[0] for i in range(n)],dtype='<u8')
    with tempfile.TemporaryDirectory() as work:
        (Path(work)/'demo.qfp.gz').write_bytes(blob)
        env = dict(os.environ,PP_PACK_DIR=work,PP_EVENT_LOG='')
        # Validate the black margins and alpha as well as the fitted crop.
        # Read one plate at a time even for a 384-pose sequence.
        with subprocess.Popen([player,'--sample-stream','demo',str(n),'0','0',str(W),str(H)],
                              env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as child:
            child.stdin.write(ticks.tobytes())
            child.stdin.close()
            for i,tick in enumerate(ticks):
                pixels = child.stdout.read(expected.nbytes)
                expected[y:y+h,x:x+w,:3] = out[i]
                check(pixels==expected.tobytes(),f'native mismatch at tick {tick}')
            check(not child.stdout.read(1) and child.wait()==0,'invalid native sample stream')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('input',type=Path)
    p.add_argument('output',type=Path)
    p.add_argument('--seconds',type=float,required=True)
    p.add_argument('--frames',type=int,default=32)
    p.add_argument('--tile',type=int,default=64)
    p.add_argument('--curves',type=int,default=16)
    p.add_argument('--penalty',type=float,default=1.)
    p.add_argument('--phases',type=int,choices=RESOLUTIONS,default=16)
    p.add_argument('--player',type=Path)
    p.add_argument('--raw',type=Path,help='write reconstructed source-grid RGB24')
    a = p.parse_args()
    clip = a.input.resolve(strict=True)
    meta = json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0',
             '-show_entries','stream=width,height','-of','json',clip]))['streams'][0]
    h,w = meta['height'],meta['width']
    validate(a.frames,h,w,a.seconds,a.tile,a.curves,a.penalty)
    raw = subprocess.check_output(['ffmpeg','-v','error','-nostdin','-noautorotate','-i',clip,
        '-map','0:v:0','-an','-vf',f'setpts=PTS-STARTPTS,fps={a.frames}/{a.seconds},scale={w}:{h}',
        '-frames:v',str(a.frames),'-pix_fmt','rgb24','-f','rawvideo','-'])
    check(len(raw)==a.frames*h*w*3,'clip too short')
    frames = np.frombuffer(raw,np.uint8).reshape(a.frames,h,w,3)
    blob,stats,out = compile_clip(frames,a.seconds,a.tile,a.curves,a.penalty,a.phases)
    if a.player:
        verify(a.player.resolve(strict=True),blob,out,stats['repeats'])
    if a.raw:
        with a.raw.open('xb') as f:
            f.write(out.tobytes())
    with a.output.open('xb') as f:
        f.write(blob)
    print(json.dumps(stats,allow_nan=False))


if __name__=='__main__':
    main()
