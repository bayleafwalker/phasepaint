"""Import a recurring shot into a self-contained editor or deliver a saved edit."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import zlib

import numpy as np
from adaptive import check, choose, compile_clip, dictionary, metrics, unique, validate, verify

HERE = Path(__file__).parent
VERSION = 'phasepaint.reel/1'
START = '<script id="reel" type="application/json">'


def bands(frames):
    """Estimate a separate translation for each directional Fourier wedge."""
    n, h, w, _ = frames.shape
    f = np.fft.fft2(frames.astype(float), axes=(1, 2))
    horizontal = abs(np.fft.fftfreq(w)) >= abs(np.fft.fftfreq(h)[:, None])
    out = np.zeros_like(frames, dtype=float)
    for wedge in (horizontal, ~horizontal):
        ref = f[0]*wedge[..., None]
        corr = np.fft.ifft2((ref*f.conj()).sum(-1), axes=(1, 2)).real
        dy, dx = np.divmod(corr.reshape(n, -1).argmax(1), w)
        # A circular roll applies the corresponding linear Fourier phase ramp.
        plate = np.fft.ifft2(ref, axes=(0, 1)).real
        for i in range(n):
            out[i] += np.roll(plate, (-dy[i], -dx[i]), axis=(0, 1))
    return out.round().clip(0, 255).astype(np.uint8)


def inspect(frames):
    a = frames.astype(np.float32)
    jumps = np.abs(a-np.roll(a, 1, axis=0)).mean((1, 2, 3))
    # Compare overlapping samples, without assuming closure at the endpoints.
    variance = float(a.var(0).mean())
    errors = [float(np.square(a[k:]-a[:-k]).mean()) for k in range(1, len(a)//2+1)]
    lag = next((i+1 for i, e in enumerate(errors) if variance and
                e <= .05*variance and e <= min(errors)+.005*variance), None)
    if lag:
        # A fade also has similar neighbours. Require the repeated template
        # to explain at least 95% of the variance over the entire interval.
        pattern = np.stack([a[i::lag].mean(0) for i in range(lag)])
        if np.square(a-pattern[np.arange(len(a))%lag]).mean() > .05*variance:
            lag = None
    return dict(period=lag, jump=int(jumps[1:].argmax()+1), seam=float(jumps[0]),
                peak=float(jumps[1:].max()), drift=float(np.abs(
                    a[:len(a)//2].mean(0)-a[len(a)//2:].mean(0)).mean()))


def encode(method, predicted, payload):
    if method == 'still':
        raw = predicted[0].tobytes()
    elif method == 'motion':
        raw = predicted[0].tobytes()+np.asarray(payload, '<u2').tobytes()
    elif payload is None:  # Source samples or baked directional synthesis
        raw = predicted.tobytes()
    else:
        plate, active, keys, colors = payload
        ids = np.full(len(plate), 65535, '<u2')
        ids[active] = keys
        raw = plate.tobytes()+ids.tobytes()+colors.tobytes()
    return base64.b64encode(zlib.compress(raw, 6)).decode()


def validate_reel(n, h, w, ms, tile, curves=1, penalty=0):
    check(all(type(x) is int for x in (n,h,w,ms,tile)), 'expected integer grid and milliseconds')
    check(ms>=n, 'allow at least one millisecond per frame')
    validate(n, h, w, ms/1000, tile, curves, penalty)
    check(n*h*w <= 4_000_000 and tile <= 128 and n <= 96, 'editor grid too large')
    check(((w+tile-1)//tile)*((h+tile-1)//tile)<=4096, 'too many regions')


def project(frames, ms, tile, curves, penalty, start=0):
    n, h, w, _ = frames.shape
    validate_reel(n,h,w,ms,tile,curves,penalty)
    regions = []
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            src = frames[:, y:y+tile, x:x+tile]
            _, rh, rw, _ = src.shape
            options = {}

            def collect(method, predicted, payload):
                data = encode(method, predicted, payload)
                options[method] = dict(data=data, **metrics(predicted.astype(np.float32)-src))

            choose(src, 4096, curves, penalty, collect=collect)
            collect('bands', bands(src), None)
            collect('footage', src, None)

            def score(name):
                row = options[name]
                return row['rmse']**2+.25*row['delta_rmse']**2+penalty*len(row['data'])/(rw*rh)

            regions.append(dict(x=x, y=y, w=rw, h=rh, options=options, review=inspect(src),
                                method=min(options, key=score), phase=0, rate=1, hold=[]))
    return dict(version=VERSION, w=w, h=h, n=n, ms=ms, start=start, tile=tile,
                rgbSHA256=hashlib.sha256(frames.tobytes()).hexdigest(), regions=regions)


def decode(row, n):
    w, h, method = row['w'], row['h'], row['method']
    size = w*h
    packet = row['options'][method]['data']
    unpack = zlib.decompressobj()
    raw = unpack.decompress(base64.b64decode(packet, validate=True), 5*size+3*n*max(size, 4096)+4*n+1)
    check(unpack.eof and not unpack.unused_data, 'invalid regional packet')
    pixels = np.frombuffer(raw, np.uint8)
    payload = None
    if method in ('footage', 'bands'):
        pred = pixels.reshape(n, h, w, 3)
    elif method == 'still':
        pred = np.broadcast_to(pixels.reshape(h, w, 3), (n, h, w, 3))
    elif method == 'motion':
        dy, dx = np.frombuffer(raw, '<u2', offset=size*3).reshape(2, n).astype(int)
        check(np.all(dy<h) and np.all(dx<w) and dy[0]==dx[0]==0, 'bad motion path')
        payload = dy, dx
        plate = pixels[:size*3].reshape(h, w, 3)
        pred = np.stack([np.roll(plate, (-a, -b), (0, 1)) for a, b in zip(dy, dx)])
    else:
        check(method in ('cycle', 'rank2', 'exact'), 'unknown method')
        plate = pixels[:size*3].reshape(size, 3)
        keys = np.frombuffer(raw, '<u2', size, size*3).astype(int)
        active = np.flatnonzero(keys != 65535)
        colors = pixels[size*5:].reshape(-1, n, 3)
        check(len(colors) <= (256 if method == 'cycle' else 4096), 'oversized palette')
        payload = plate, active, keys[active], colors
        bank = dictionary(colors, 16) if method == 'cycle' else colors
        pred = np.broadcast_to(plate, (n, size, 3)).copy()
        pred[:, active] = bank[keys[active]].transpose(1, 0, 2)
        pred = pred.reshape(n, h, w, 3)
    return pred, payload, len(packet)


def assemble(doc, native=True):
    check(doc['version']==VERSION, 'unsupported reel')
    w, h, tile, n, ms = (doc[k] for k in ('w','h','tile','n','ms'))
    validate_reel(n,h,w,ms,tile)
    out = np.empty((n, h, w, 3), np.uint8)
    parts = {}
    grid = [(x,y) for y in range(0,h,tile) for x in range(0,w,tile)]
    check(len(grid)==len(doc['regions']), 'missing region')
    for (x,y), row in zip(grid, doc['regions']):
        rw, rh = min(tile,w-x), min(tile,h-y)
        check((x,y,rw,rh)==tuple(row[k] for k in ('x','y','w','h')), 'invalid region')
        phase, rate, hold = row['phase'], row['rate'], row['hold']
        check(type(phase) is int and 0<=phase<n and type(rate) is int and -4<=rate<=4
              and all(type(i) is int and 0<=i<rw*rh for i in hold), 'invalid edit')
        order = (np.arange(n)*rate+phase)%n
        src, payload, cost = decode(row,n)
        pred = src[order]
        pred.reshape(n,-1,3)[:,hold] = src[0].reshape(-1,3)[hold]
        out[:,y:y+rh,x:x+rw] = pred
        method = row['method']
        if native and (hold or method in ('footage','bands')):
            colors, ids = unique(pred.reshape(n,-1,3).transpose(1,0,2))
            payload = np.zeros((rw*rh,3), np.uint8), np.arange(rw*rh), ids, colors
            method, order = 'exact', np.arange(n)
        if native and method in ('exact','rank2'):
            pages = next(p for p in (1,2,4,8,16) if 24*p>=n)
            check(len(payload[3])<=4096//pages, f'region {x},{y} exceeds native palette, use FFV1 or smaller tiles')
        if method == 'motion':
            # LIFT reads the original plate even for a nonzero starting phase.
            payload = (*payload, src[0])
        parts[x,y] = method, pred, payload, cost, order
    return out, parts


def import_clip(args):
    clip = args.input.resolve(strict=True)
    check(args.start>=0, 'negative start')
    info = subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0',
        '-show_entries','stream=width,height','-of','json',clip])
    stream = json.loads(info)['streams'][0]
    h,w,n = stream['height'],stream['width'],args.frames
    validate_reel(n,h,w,args.ms,args.tile,args.curves,args.penalty)
    raw = subprocess.check_output(['ffmpeg','-v','error','-nostdin','-noautorotate',
        '-ss',f'{args.start/1000:.3f}','-i',clip,'-map','0:v:0','-an','-vf',
        f'setpts=PTS-STARTPTS,fps={1000*n}/{args.ms}', '-frames:v',str(n),
        '-pix_fmt','rgb24','-f','rawvideo','-'])
    check(len(raw)==n*h*w*3,'clip too short for interval')
    frames = np.frombuffer(raw,np.uint8).reshape(n,h,w,3)
    doc = project(frames,args.ms,args.tile,args.curves,args.penalty,args.start)
    template = (HERE/'reel.html').read_text()
    with args.output.open('x') as f:
        f.write(template.replace('REEL_DATA', json.dumps(doc, separators=(',',':'), allow_nan=False)))
    print(json.dumps(dict(regions=len(doc['regions']), bytes=args.output.stat().st_size,
                          rgbSHA256=doc['rgbSHA256'])))


def deliver(args):
    doc = json.loads(args.input.read_text().split(START,1)[1].split('</script>',1)[0])
    frames, parts = assemble(doc,args.command=='native')
    n,h,w,_ = frames.shape
    if args.command=='native':
        blob, stats, out = compile_clip(frames,doc['ms']/1000,doc['tile'],selections=parts)
        check(np.array_equal(out,frames),'native assembly mismatch')
        if args.player:
            verify(args.player,blob,frames,stats['repeats'])
        stats['speed_error_percent'] = 100*(stats['repeats']*doc['ms']/32000-1)
        for key in ('rmse','delta_rmse','tiles'):
            del stats[key]  # Input here is the approved edit, not the original shot.
        with args.output.open('xb') as f:
            f.write(blob)
        print(json.dumps(stats))
    elif args.command=='video':
        subprocess.run(['ffmpeg','-v','error','-n','-f','rawvideo','-pix_fmt','rgb24',
            '-s',f'{w}x{h}','-r',f'{1000*n}/{doc["ms"]}','-i','-','-c:v','ffv1',
            '-pix_fmt','bgr0','-f','matroska',args.output.resolve()], input=frames.tobytes(),check=True)
    else:
        check(args.time>=0, 'negative timestamp')
        pose = args.time%doc['ms']*n//doc['ms']
        with args.output.open('xb') as f:
            f.write(f'P6\n{w} {h}\n255\n'.encode()+frames[pose].tobytes())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command',required=True)
    for name in ('import','native','video','seek'):
        cmd = commands.add_parser(name)
        cmd.add_argument('input',type=Path)
        cmd.add_argument('output',type=Path)
        if name=='import':
            cmd.add_argument('--start',type=int,default=0,help='start in milliseconds')
            cmd.add_argument('--ms',type=int,required=True,help='loop duration in milliseconds')
            cmd.add_argument('--frames',type=int,default=32)
            cmd.add_argument('--tile',type=int,default=32)
            cmd.add_argument('--curves',type=int,default=4)
            cmd.add_argument('--penalty',type=float,default=1.)
        if name=='native':
            cmd.add_argument('--player',type=Path)
        if name=='seek':
            cmd.add_argument('--time',type=int,required=True,help='elapsed milliseconds')
    args = parser.parse_args()
    try:
        (import_clip if args.command=='import' else deliver)(args)
    except (ValueError, KeyError, TypeError, IndexError, OSError, zlib.error, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
