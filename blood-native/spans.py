"""Measure LFB composition on identical sparse, dense and held timelines."""
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile

from holds import write, unpack


def plate(width):
    # A moving strip passes behind fixed foreground ink, leaves the screen,
    # then reappears on the clipped bottom right. Every row has static ink.
    words = [0x3142464c,1720,720,144,1,3,0,0xff000000,4,1,0]

    def layer(colour, clock, poses):
        words.extend([colour,clock,len(poses)])
        cursor = len(words)+len(poses)+1
        for pose in poses:
            words.append(cursor)
            cursor += 2*len(pose)
        words.append(cursor)
        for pose in poses:
            for a,b in pose:
                words.extend([a,b])

    def rect(x,y,w,h):
        return [(r*1720+x,r*1720+x+w) for r in range(y,y+h)]

    layer(0xff352015,64,[rect(0,0,1720,720)])
    h = 720 if width == 1720 else 24
    layer(0xff267bb5,0,[rect(0,0,width,h), rect(1720-width,720-h,width,h),
                        [],rect(0,720-h,width,h)])
    layer(0xffc9390f,64,[rect(8,0,6,720)])
    return words


def main(binaries):
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, PP_PACK_DIR=tmp, PP_EVENT_LOG='')
        ferry = Path(__file__).resolve().parents[1]/'experiments/living/ferry/last-ferry.qfp.gz'
        for scene,data in [('sparse',plate(32)),('dense',plate(1720)),('held',unpack(ferry))]:
            write(Path(tmp)/'demo.qfp.gz',data)
            results = [[] for _ in binaries]
            for i in range(3):
                for j in (range(len(binaries)) if i%2==0 else reversed(range(len(binaries)))):
                    def run(*args):
                        return subprocess.run([binaries[j], *args], env=env, check=True,
                            timeout=45, capture_output=True).stderr.decode()
                    if not i:
                        for tick in range(1,5):
                            run('--check','demo',str(tick))
                    draws = [int(x[5:]) for x in run('--bench','demo').splitlines() if x.startswith('draw ')]
                    if len(draws) != 384:
                        raise ValueError('incomplete loop')
                    results[j].append(statistics.mean(draws)/1000)
            print(scene, 'median of three mean draw times in us',
                  [round(statistics.median(r),3) for r in results],flush=True)


if __name__ == '__main__':
    if len(sys.argv)<2:
        sys.exit('spans.py PLAYER [PLAYER ...]')
    main(sys.argv[1:])
