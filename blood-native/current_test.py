"""Test ambient live deadlines against an independent per-millisecond scan."""
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

from holds import write
from pacing import build


def sample(ms, clock, seed, amount, hz):
    def knot(index):
        if not index:
            return 0
        mask = 2**32-1
        x = ((index&mask)+(index>>32)*65537+seed*65521+clock*104729)&mask
        x = ((x^(x>>16))*2246822507)&mask
        x = ((x^(x>>13))*3266489909)&mask
        return (x^(x>>16))%1501
    k, t = divmod(max(0,ms-5000),17000)
    scale = 17000**3
    shift = (knot(k)*scale+(knot(k+1)-knot(k))*t*t*(51000-2*t))*amount//(scale*100)
    return (ms+shift)*hz//1000


def check(path):
    pack = path/'demo.qfp.gz'
    # Two strips moving on opposing clocks, with gaps and a held pose.
    words = [0x3142464c,4,2,12,2,2,0,0xff204060,3,1,0,5,4,2,
             0xff102080,1,2,20,22,24,1720,1722,1722,1724,
             0xfff0a520,0,3,31,33,35,37,0,1,1,2,2,3]
    write(pack,words)
    env = dict(os.environ,PP_PACK_DIR=str(path),PP_EVENT_LOG='',PP_STATS='0')
    seed = 4294967295

    def state(t, day):
        a,b = (sample(t,i,seed,100,12) for i in range(2))
        return a%3, (2-b)%5*2//5, (t%day)*1024//day if day else 0

    for day in (0,60000):
        for start in (0,21500,59850,3915100000):
            end = start+850
            changes = [t for t in range(start+1,end+500) if state(t,day)!=state(t-1,day)]
            entries = [0]+([start] if start else [])+[t for t in changes if t<=end]
            events = ''.join(f'{t*1000000} {6 if t==start else 0} 1\n' for t in entries[1:])
            log = subprocess.check_output([path/'player','--flow','demo',str(seed),'100',str(day//1000)],
                input=events.encode(),env=env,timeout=10).decode().splitlines()
            shown = [int(x.split()[1]) for x in log if x.startswith('draw ')]
            waits = [int(x.split()[1]) for x in log if x.startswith('wait ')]
            if shown != entries:
                raise AssertionError((entries,shown))
            for t,timeout in zip(shown,waits,strict=True):
                if t<start:
                    continue
                actual = next(c for c in changes if c>t)-t
                if timeout != actual:
                    raise AssertionError(('missed boundary',day,t,timeout,actual))
            # Compare the live retained texture with the batch output after
            # arbitrary stalls, using the full background outside the crop.
            frames = subprocess.check_output([path/'player','--flow-stream','demo',str(len(entries)),
                str(seed),'100',str(day//1000)],input=struct.pack(f'<{len(entries)}Q',*entries),env=env)
            crcs = [int(x.split()[3]) for x in log if x.startswith('draw ')]
            for i,crc in enumerate(crcs):
                f = frames[i*32:(i+1)*32]
                # The padding stays at the original clear colour across relighting.
                plate = bytearray(struct.pack('<I',words[7])*(1720*720))
                plate[:16],plate[6880:6896] = f[:16],f[16:]
                if crc != zlib.crc32(plate):
                    raise AssertionError(('live/stream mismatch',day,entries[i]))
    print('Eight forward/reverse live windows, daylight, stalls and distant replays passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        build(Path(tmp))
        check(Path(tmp))
