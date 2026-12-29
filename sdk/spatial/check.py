"""Fresh-process witnesses. No windowing server, network or scene history."""
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
BIN = HERE / 'night-mail'

def draw(*args, invalid=False):
    result = subprocess.run([BIN, *map(str, args)], capture_output=True, timeout=30)
    if invalid:
        assert result.returncode == 2 and not result.stdout, args
        return
    assert result.returncode == 0, (args, result.stderr)
    assert len(result.stdout) == args[-2]*args[-1]*4, args
    assert set(result.stdout[3::4]) == {255} and len(set(result.stdout)) > 8, args
    return result.stdout

def crop(data, stride, x, y, w, h):
    return b''.join(data[4*(j*stride+x):4*(j*stride+x+w)] for j in range(y,y+h))

def check_overlap(x,y,tick):
    # Non-integral 2.5 world units per output pixel. The second viewport
    # begins 22 and 14 output pixels later on precisely the same lattice.
    first = draw(tick,x,y,430,180,172,72)
    second = draw(tick,x+55,y+35,240,100,96,40)
    assert crop(first,172,22,14,96,40) == second, (x,y,tick)

def check():
    last = (1<<64)-1
    for bad in [(-1,0,0,1,1,1,1),(last+1,0,0,1,1,1,1),(0,last,0,2,2,2,2),
                (0,0,0,1,1,(1<<32)+1,1),(0,0,0,1,1,3441,1),
                (0,0,0,1,1,1,1441),(0,0,0,1,0,1,1),(0,1,0,68800,1,1,1),
                ('--field',0,0,1,3440000,1440000,1,1),('nan',0,0,1,1,1,1)]:
        draw(*bad, invalid=True)
    check_overlap(14120,16600,301)
    check_overlap(14200,20800,2880)
    check_overlap(39500,13500,last)
    room = (14292-32,16700-32,64,64,64,64)
    assert draw(0,*room) != draw(600,*room)
    assert draw(last,*room) == draw(last%5760,*room)
    # The last sample requires a product larger than signed int32.
    fit = draw('--field',45,0,0,3440000,1440000,688,288)
    corner = draw('--field',45,3440000-2500,1440000-2500,24,16,24,16)
    assert fit[-4:] == corner[:4]
    print('10 malformed requests, three overlapping views, seek wrap, animation and field corner passed')

if __name__ == '__main__':
    check()
