"""Measure local River hours and software video delivery, never retain images."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import platform
import random
import resource
import statistics
import struct
import subprocess as sp
import tempfile
import time

import numpy as np

W, H, FPS = 320, 180, 12
PIXELS = W*H
FF = ['ffmpeg', '-v', 'error', '-nostdin', '-filter_threads', '1', '-threads', '1']


def schedule(frames):
    if not 1 <= frames <= 65536:
        raise ValueError('Blood expects 1–65536 samples')
    return struct.pack(f'<{frames}Q', *((i*1000+FPS-1)//FPS for i in range(frames)))


def blood(player, count, day=0):
    return [player, '--flow-stream', 'demo', str(count), '71', '60', str(day)]


def encode(rgba, path, exact):
    codec = ['libx264rgb', '-pix_fmt', 'rgb24', '-crf', '0'] if exact else [
        'libx264', '-pix_fmt', 'yuv420p', '-crf', '20']
    sp.run(FF+['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{W}x{H}', '-r', str(FPS),
               '-i', '-', '-c:v', *codec, '-preset', 'medium', '-threads', '1', path],
           input=rgba, check=True)


def video(path, loops, fmt='rgba'):
    return FF+['-hwaccel', 'none', '-stream_loop', str(loops-1), '-i', path,
               '-an', '-fps_mode', 'passthrough', '-c:v', 'rawvideo', '-threads', '1',
               '-pix_fmt', fmt, '-f', 'rawvideo', '-']


def quality(reference, decoded, frames, exact):
    if len(reference) != frames*PIXELS*4 or len(decoded) != len(reference):
        raise ValueError('wrong frame count or dimensions')
    if exact and decoded != reference:
        raise ValueError('lossless round trip changed pixels')
    a, b = [np.frombuffer(data, 'u1').reshape(-1, 4) for data in (reference, decoded)]
    if not np.all(a[:, 3] == 255) or not np.all(b[:, 3] == 255):
        raise ValueError('RGB benchmark requires opaque frames')
    if decoded == reference:
        return {'rgb_rmse': 0, 'rgb_psnr_db': None, 'peak_error': 0}
    err = a[:, :3].astype('f')-b[:, :3]
    rmse = float(np.sqrt(np.mean(err*err, dtype='d')))
    return {'rgb_rmse': round(rmse, 3), 'rgb_psnr_db': round(20*math.log10(255/rmse), 3),
            'peak_error': int(abs(err).max())}


def seam_stats(ref, frames):
    a = np.frombuffer(ref, 'u1').reshape(frames, PIXELS, 4)[:, :, :3]
    def distance(i):
        diff = a[i].astype('f')-a[i-1]
        return float(np.sqrt(np.mean(diff*diff, dtype='d')))
    changes = [distance(i) for i in range(1, frames)]
    return dict(wrap=round(distance(0), 3), median=round(statistics.median(changes), 3),
                p95=round(float(np.quantile(changes, .95)), 3))


def verify_loops(cmd, first):
    # Demuxer looping must not lose frames at the MP4 boundary.
    data = sp.check_output(cmd)
    if len(data) != 2*len(first) or data[:len(first)] != first or data[len(first):] != first:
        raise ValueError('two-loop replay drifted')


def timed(cmd, payload, env):
    def cpu():
        usage = resource.getrusage(resource.RUSAGE_CHILDREN)
        return usage.ru_utime+usage.ru_stime
    start, prev = time.perf_counter(), cpu()
    sp.run(cmd, input=payload, stdout=sp.DEVNULL, env=env, check=True)
    return cpu()-prev, time.perf_counter()-start


def run(pack, player, frames, total, runs, tmp):
    env = dict(os.environ, PP_PACK_DIR=str(pack.parent), PP_STATS='0', PP_EVENT_LOG='')
    ref = sp.check_output(blood(player, frames), input=schedule(frames), env=env)
    quality(ref, ref, frames, True)
    replay = sp.check_output(blood(player, 2*frames), input=schedule(frames)*2, env=env)
    if replay != ref*2:
        raise ValueError('Blood seek to start changed the second pass')
    del replay
    payload = schedule(frames)*(total//frames)
    jobs = {'blood_loop': (blood(player, total), payload),
            'blood_continuous': (blood(player, total), schedule(total)),
            'blood_day120': (blood(player, total, 120), schedule(total))}
    report = {'pack_bytes': pack.stat().st_size, 'pack_sha256': hashlib.sha256(pack.read_bytes()).hexdigest(),
              'rgba_sha256': hashlib.sha256(ref).hexdigest(), 'clip_frames': frames}
    report['clip_rgb_change'] = seam_stats(ref, frames)
    for exact in (True, False):
        name = 'x264rgb' if exact else 'x264'
        path = tmp/(name+'.mp4')
        encode(ref, path, exact)
        decoded = sp.check_output(video(path, 1))
        report[name] = dict(bytes=path.stat().st_size, **quality(ref, decoded, frames, exact))
        verify_loops(video(path, 2), decoded)
        jobs[name] = video(path, total//frames), b''
        if not exact:
            jobs['x264_yuv_sink'] = video(path, total//frames, 'yuv420p'), b''
    # Warm up one full round. Interleave methods in a reproducible order.
    order = list(jobs)
    rng = random.Random(71)
    results = {name: [] for name in order}
    for repeat in range(runs+1):
        rng.shuffle(order)
        for name in order:
            cpu, wall = timed(*jobs[name], env)
            if repeat:
                results[name].append((cpu*1e6/total, wall*1e6/total))
    for name, pairs in results.items():
        cpu, wall = zip(*pairs)
        report[name] = dict(report.get(name, {}), cpu_us=[round(x, 2) for x in cpu],
                            median_cpu_us=round(statistics.median(cpu), 2),
                            median_wall_us=round(statistics.median(wall), 2))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, help='directory containing demo.qfp.gz')
    parser.add_argument('--player', default=os.environ.get('PLAYER'))
    parser.add_argument('--seconds', choices=(4, 12), type=int, required=True)
    parser.add_argument('--runs', type=int, default=7)
    args = parser.parse_args()
    if not args.player or args.runs < 3:
        parser.error('set PLAYER and request at least three measured rounds')
    player = Path(args.player).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='river-cost-') as tmp:
        result = run(args.directory.resolve()/'demo.qfp.gz', player, FPS*args.seconds,
                     120*FPS, args.runs, Path(tmp))
    result.update(ffmpeg=sp.check_output(['ffmpeg', '-version'], text=True).splitlines()[0],
                  platform=platform.platform(), player_sha256=hashlib.sha256(player.read_bytes()).hexdigest(),
                  frames_per_run=120*FPS)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
