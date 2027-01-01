"""Reconstruct Linux pipe replies and measure wall time through host composition."""
import hashlib
import json
from pathlib import Path
from statistics import median
import struct
import subprocess
import sys
import time
import tempfile
import zipfile
import zlib

from stream import packet


def apply(frame, w, h, payload):
    if len(payload) == w*h*4:
        return bytearray(payload)
    if frame is None or len(payload) > w*h*4:
        raise ValueError('missing full frame')
    offset = 0
    last = -1
    while offset < len(payload):
        x, y, width, height = struct.unpack_from('<4H', payload, offset)
        offset += 8
        if (x % 8 or y % 8 or not width or x+width > w or y >= h or
                (width % 8 and x+width != w) or height != min(8, h-y) or
                y*w+x <= last or offset+4*width*height > len(payload)):
            raise ValueError('invalid rectangle')
        last = y*w+x+width-1
        for line in range(y, y+height):
            start = 4*(line*w+x)
            frame[start:start+4*width] = payload[offset:offset+4*width]
            offset += 4*width
    return frame


def exercise(root, command, painting, rows, delta, cycles, grid=None):
    limit = max(r['width']*r['height'] for r in rows)
    flag = '--stream-delta' if delta else '--stream'
    policy = [] if grid is None else ['--grid-pixels',str(grid[0]),'--grid-strips',str(grid[1])]
    records = {r['request']:packet((root/r['request']).read_bytes()) for r in rows}
    previous = None
    size = None
    frame = None
    kinds = [0, 0, 0]
    elapsed = []
    transferred = 0
    with subprocess.Popen([*command, root/painting, flag, str(limit), *policy],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
        # Revisit the first view, then repeat it without a change.
        for i, row in enumerate((rows + rows[:1]*2)*cycles):
            name = row['request']
            w, h = row['width'], row['height']
            data = records[name]
            start = time.perf_counter_ns()
            reader.stdin.write(data)
            reader.stdin.flush()
            line = reader.stdout.readline(4096)
            fields = line.decode('ascii').split()
            if fields[:2] != [str(w), str(h)] or fields[2+delta:] != row.get('events', []):
                raise ValueError(f'{name}: incorrect reply metadata')
            n = int(fields[2]) if delta else 4*w*h
            if not 0 <= n <= 4*w*h or (delta and data == previous and n):
                raise ValueError(f'{name}: incorrect payload length')
            payload = reader.stdout.read(n)
            if len(payload) != n:
                raise ValueError(f'{name}: incomplete payload')
            frame = apply(frame if size == (w,h) else None, w, h, payload) if delta else payload
            if i:
                elapsed.append((time.perf_counter_ns()-start)/1e6)
            transferred += n+len(line)
            kinds[0 if not n else 1 if n < 4*w*h else 2] += 1
            previous, size = data, (w,h)
            if 'rgba256' not in row and 'pixels' not in row and not delta:
                row['rgba256'] = hashlib.sha256(frame).hexdigest()
            if 'pixels' in row:
                valid = frame == (root/row['pixels']).read_bytes()
            else:
                valid = hashlib.sha256(frame).hexdigest() == row['rgba256']
            if not valid:
                raise ValueError(f'{name}: reconstructed pixels differ')
        status = Path(f'/proc/{reader.pid}/status').read_text()
        peak = int(status.split('VmHWM:')[1].split()[0])
        reader.stdin.close()
        if reader.wait(timeout=10) or reader.stdout.read():
            raise ValueError('bad stream exit')
    print(painting, flag, grid or "default", sum(kinds), kinds, transferred, 'B',
          round(median(elapsed),3), 'ms median', round(sorted(elapsed)[int(.95*len(elapsed))],3),
          'ms p95', peak, 'KiB peak', flush=True)
    return kinds


def check(root, command, cycles):
    block = struct.pack('<4H', 0, 0, 8, 8) + bytes(256)
    outside = struct.pack('<4H', 0, 0, 17, 8) + bytes(544)
    for bad in (block[:-1], block+block, outside):
        try:
            apply(bytearray(1024), 16, 16, bad)
        except ValueError:
            continue
        raise ValueError('accepted invalid rectangle')
    groups = {}
    for manifest in ('cases.json', 'cameras.json'):
        for row in json.loads((root / manifest).read_text()):
            if 'reject' not in row:
                groups.setdefault(row['painting'], []).append(row)
    totals = [0,0,0]
    for painting, rows in groups.items():
        if cycles > 1:
            exercise(root, command, painting, rows, False, cycles)
        counts = exercise(root, command, painting, rows, True, cycles)
        totals = [a+b for a,b in zip(totals, counts)]
    if not all(totals) or sum(totals) != 177*cycles:
        raise ValueError(f'missing delta coverage {totals}')


def panorama(root, command, wide):
    # Recompose at stable dimensions across changing clocks, holds and
    # a camera shift. Odd sizes exercise clipped blocks and the final strip.
    requests = ['before', 'start', 'partial', 'last', 'bound', 'end']
    rows = []
    sizes = [(1031, 519), (1031, 518)]
    if wide:
        sizes.append((3440, 1440))
    for w,h in sizes:
        for i, label in enumerate(requests):
            record = bytearray((root/f'PN01-{label}.pr').read_bytes())
            struct.pack_into('<4I', record, 20, 0 if i < 4 else 200, 0, 68200, 28800)
            struct.pack_into('<2I', record, 36, w, h)
            struct.pack_into('<I', record, len(record)-4, zlib.crc32(record[:-4]))
            name = f'strip-{w}-{h}-{label}.pr'
            (root/name).write_bytes(record)
            rows.append(dict(width=w, height=h, request=name))
    exercise(root, command, 'PN01.pp', rows, False, 1)
    kinds = exercise(root, command, 'PN01.pp', rows, True, 1)
    if not kinds[1]:
        raise ValueError('no partial panorama replies')


def compact(archive, command):
    with tempfile.TemporaryDirectory() as work:
        with zipfile.ZipFile(archive) as kit:
            kit.extractall(work)
        root = Path(work)/'phasepaint-v2'
        record = bytearray((root/'grid-overview.pr').read_bytes())
        painting = 'camera-lift.qfp.gz'
        for moving in (False, True):
            rows = []
            for sample in range(48):
                crop = (697+sample,303,811,301) if moving else (0,0,1720,720)
                struct.pack_into('<Q4I',record,12,sample,*crop)
                struct.pack_into('<I',record,len(record)-4,zlib.crc32(record[:-4]))
                name = f'view-{sample}.pr'
                (root/name).write_bytes(record)
                rows.append(dict(width=501,height=213,request=name))
            print('pan' if moving else 'fixed')
            # Generate every digest without strips before checking compact views.
            exercise(root,command,painting,rows,False,1)
            for policy in [None,(4608,24)]:
                if policy:
                    exercise(root,command,painting,rows,False,1,policy)
                exercise(root,command,painting,rows,True,1,policy)


def benchmark(archive, command):
    with tempfile.TemporaryDirectory() as work:
        with zipfile.ZipFile(archive) as kit:
            kit.extractall(work)
        root = Path(work)/'phasepaint-v2'
        check(root, command, 5)
        panorama(root, command, True)
        for view in json.loads((root/'cameras.json').read_text()):
            if view['path'] != 'zoom' or view['step'] != 3:
                continue
            record = bytearray((root/view['request']).read_bytes())
            rows = []
            for sample in range(48):
                struct.pack_into('<Q', record, 12, sample)
                struct.pack_into('<I', record, len(record)-4, zlib.crc32(record[:-4]))
                name = f'fixed-{sample}.pr'
                (root/name).write_bytes(record)
                rows.append(dict(width=view['width'], height=view['height'], request=name))
            # The full stream supplies all pixel digests for these added samples.
            for delta in (False, True):
                exercise(root, command, view['painting'], rows, delta, 1)


if __name__ == '__main__' and sys.argv[1] == '--compact':
    compact(Path(sys.argv[2]), sys.argv[3:])
elif __name__ == '__main__' and sys.argv[1] == '--bench':
    benchmark(Path(sys.argv[2]), sys.argv[3:])
elif __name__ == '__main__':
    check(Path(sys.argv[1]), sys.argv[3:], int(sys.argv[2]))
    panorama(Path(sys.argv[1]), sys.argv[3:], False)
