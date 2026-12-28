"""Measure one fixed painting against a lossless software video of the same pixels."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import resource
import subprocess as sp
import tempfile
import time

HERE = Path(__file__).resolve().parent


def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime


def timed(command):
    start, before = time.monotonic(), cpu()
    sp.run(command,check=True,stdout=sp.DEVNULL,stderr=sp.DEVNULL)
    return dict(cpu=round(cpu()-before,3),wall=round(time.monotonic()-start,3))


def digest(command):
    h = hashlib.sha256()
    size = 0
    with sp.Popen(command,stdout=sp.PIPE) as p:
        for chunk in iter(lambda:p.stdout.read(1024*1024),b''):
            h.update(chunk)
            size += len(chunk)
        if p.wait() or size != 1720*720*4*384:
            raise RuntimeError(f'unexpected stream length {size} bytes')
    return h.digest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('player')
    parser.add_argument('--inject',action='store_true')
    a = parser.parse_args()
    os.environ['PP_PACK_DIR'] = str(HERE)
    native = [a.player,'--stream','demo']
    ff = ['ffmpeg','-nostdin','-v','error']
    with tempfile.TemporaryDirectory() as d:
        clip = Path(d)/'study.h264'
        encode = ff+['-f','rawvideo','-s','1720x720','-pix_fmt','rgba','-framerate','12','-i','-',
                     '-c:v','libx264rgb','-crf','0','-preset','medium','-threads','1',clip]
        with sp.Popen(native,stdout=sp.PIPE) as p:
            sp.run(encode,stdin=p.stdout,check=True)
            if p.wait():
                raise RuntimeError('native stream failed')
        decode = ff+['-threads','1','-i',clip,'-fps_mode','passthrough','-threads','1','-pix_fmt','rgba','-f','rawvideo','-']
        if a.inject:
            decode[-1:-1] = ['-vf','negate']
        if digest(native) != digest(decode):
            raise AssertionError('RGBA streams differ')
        print(json.dumps(dict(frames=384,pack=(HERE/'demo.qfp.gz').stat().st_size,
                              h264=clip.stat().st_size,native=[timed(native) for _ in range(3)],
                              video=[timed(decode) for _ in range(3)])))


if __name__ == '__main__':
    main()
