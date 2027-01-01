"""Check compact stream recovery in a relocated SDK with fresh camera requests."""
from pathlib import Path
import subprocess
import sys
import tempfile


def run(cmd, data=b'', code=0):
    p = subprocess.run(cmd, input=data, capture_output=True, timeout=30)
    if p.returncode != code or p.stderr:
        raise ValueError(f'{cmd} returned {p.returncode} {p.stderr[:120]!r}')
    return p.stdout


def exercise(reader, media):
    base = [*reader, media]
    opts = ['--grid-pixels','48','--grid-strips','2']
    def view(w,h,cols,rows):
        saved = run([*base,'--save','--view','689','291',str(w),str(h),str(cols),str(rows)])
        with tempfile.TemporaryDirectory() as work:
            path = Path(work)/'input.pr'
            path.write_bytes(saved)
            pixels = run([*base,'--request',path])
        if len(pixels) != cols*rows*4:
            raise ValueError('bad reference frame')
        return len(saved).to_bytes(4,'little')+saved, pixels

    first, a = view(17,4,91,30)
    small, b = view(12,4,40,18)
    ragged, _ = view(17,5,91,30)
    wide, _ = view(49,1,65,1)
    for mode in ('--stream','--stream-delta'):
        cmd = [*base, mode, '2730', *opts]
        def frame(w,h,pixels,repeat=False):
            if mode == '--stream':
                return f'{w} {h}\n'.encode()+pixels
            data = b'' if repeat else pixels
            return f'{w} {h} {len(data)}\n'.encode()+data
        refuse = b'0 0 limit\n'
        full = frame(91,30,a)
        expected = refuse+full+refuse+frame(91,30,a,True)+frame(40,18,b)+refuse+full
        data = wide+first+ragged+first+small+wide+first
        if run(cmd,data) != expected:
            raise ValueError(f'{media} {mode} lost a reply or the retained frame')
        for bad in (first[:-1],first[:-1]+bytes([first[-1]^1])):
            if run(cmd,first+bad,2) != full:
                raise ValueError('bad record was treated as a grid refusal')
        if run([*base,mode,'2729',*opts], first,2):
            raise ValueError('exceeded resident output cap')
        if run([*reader,'lfb.pp',mode,'2730',*opts],b'',2):
            raise ValueError('unexpected layered reply')


if __name__ == '__main__':
    for name in ('qfp1.pp','qfp2.pp'):
        exercise(sys.argv[1:], name)
    print('Compact streams preserved prior frames across row and strip refusals')
