"""Fresh-process witnesses. No windowing server, network or scene history."""
import gzip
import subprocess
from struct import pack
from tempfile import TemporaryDirectory
from zlib import crc32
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

def check_records(root):
    # Build records independently of both SDKs, recomputing the outer CRC
    # even for broken packages to exercise validation below the envelope.
    sample = (1 << 64) - 1
    view = (12460, 16600, 3440, 1440, 172, 72)
    mail = b'SP01' + pack('<I', 1)
    field = b'SP01' + pack('<I', 2)
    def package(data, meta=b'{"title":"Test","clocks":[]}'):
        return (pack('<4sIII', b'PP01', 48+len(meta)+len(data), 2, 0)
                + pack('<4sIII', b'META', 48, len(meta), crc32(meta))
                + pack('<4sIII', b'DATA', 48+len(meta), len(data), crc32(data))
                + meta + data)
    def request(data, rect=view):
        body = pack('<4sIIQ6I', b'PR01', crc32(data), len(data), sample, *rect)
        return body + pack('<I', crc32(body))
    def run(data, saved=None, expected=None):
        edition, record = root/'scene.pp', root/'view.pr'
        edition.write_bytes(data)
        record.write_bytes(request(data) if saved is None else saved)
        result = subprocess.run([BIN, edition, '--request', record], capture_output=True, timeout=30)
        if expected is None:
            assert result.returncode == 2 and not result.stdout, result.stderr
        else:
            assert result.returncode == 0 and result.stdout == expected, result.stderr
    for data, flags in [(mail, ()), (field, ('--field',))]:
        expected = draw(*flags, sample, *view)
        for payload in [data, gzip.compress(data)]:
            run(payload, expected=expected)
            run(package(payload), expected=expected)
    for bad in [b'', mail[:-1], mail+b'x', b'SP01'+pack('<I', 3),
                package(mail, b'{"clocks":["bad"]}'), package(mail, b'{"code":1}'),
                package(mail)[:-1]+b'x', gzip.compress(mail)+b'x',
                gzip.compress(mail+b'x'), gzip.compress(mail)[:-1], bytes(65537)]:
        run(bad)
    for saved in [request(field), request(mail)[:-1], request(mail)+b'x',
                  request(mail, (68800,0,1,1,1,1)), request(mail, (0,0,1,1,3441,1)),
                  request(mail)[:-4]+bytes(4)]:
        run(mail, saved)
    print('Eight spatial edition round trips and 17 malformed editions or views passed')

def check():
    with TemporaryDirectory() as root:
        check_records(Path(root))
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
