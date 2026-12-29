"""Decode the native rectangle streams and compare every retained physical pixel."""
import json
import os
from pathlib import Path
import struct
import subprocess
import sys

import numpy as np

PACK = Path(__file__).resolve().parents[2] / "blood-native/packs"


def decode(data, w, h, count):
    pos = 0
    ring = np.zeros((h, w), '<u4')
    for i in range(count):
        serial, x, y, n = struct.unpack_from('<4I', data, pos)
        pos += 16
        if serial != i or n > 512 or x >= w or y >= h:
            raise ValueError('frame')
        changed = np.zeros_like(ring, dtype=bool)
        for _ in range(n):
            a, b, cw, ch = struct.unpack_from('<4I', data, pos)
            pos += 16
            if not cw or not ch or a + cw > w or b + ch > h:
                raise ValueError('bounds')
            tile = changed[b:b+ch, a:a+cw]
            if tile.any():
                raise ValueError('overlap')
            tile[:] = True
            ring[b:b+ch, a:a+cw] = np.frombuffer(data, '<u4', cw*ch, pos).reshape(ch, cw)
            pos += 4*cw*ch
        if i == 0 and not changed.all():
            raise ValueError('incomplete')
        yield x, y, ring, n, changed
    if pos != len(data):
        raise ValueError('trailing')


def check(binary, w, h, plan):
    payload = b''.join(struct.pack('<QII', *item) for item in plan)
    def run(mode):
        return subprocess.check_output([binary, 'demo', str(w), str(h), str(len(plan)), mode],
            input=payload, stderr=subprocess.PIPE, env=dict(os.environ, PP_PACK_DIR=str(PACK)))
    modes = ['delta', 'join', 'wide']
    costs = {mode:dict(calls=0,pixels=0) for mode in modes}
    readers = [decode(run(m), w, h, len(plan)) for m in modes]
    for base, small, wide in zip(*readers, strict=True):
        for mode, price, update in zip(modes, [0,512,4096], [base,small,wide]):
            x,y,rgba,n,changed = update
            if base[:2] != (x,y) or not np.array_equal(base[2],rgba):
                raise ValueError('wrong ring pixels')
            if n>base[3] or (base[4] & ~changed).any():
                raise ValueError('missing damage')
            if changed.sum() > base[4].sum() + (base[3]-n)*price:
                raise ValueError('upload budget')
            costs[mode]['calls'] += n
            costs[mode]['pixels'] += int(changed.sum())
    print(json.dumps(dict(width=w,height=h,frames=len(plan),costs=costs)))
    return costs


if __name__ == '__main__':
    # Two individually valid rectangles still may intersect.
    packet = struct.pack('<14I', 0,0,0,2, 0,0,1,1,1, 0,0,1,1,1)
    try:
        list(decode(packet, 1, 1, 1))
    except ValueError as exc:
        if str(exc) != 'overlap':
            raise
    else:
        raise AssertionError('overlap accepted')
    for w,h in [(127,69),(523,269),(960,540)]:
        plan = [(i,180+i,i) for i in range(24)]
        plan += [(23,203,23), (2**50+9,0,0), (0,1720-w,720-h)]
        plan += [(i%8, 1720-w-i%73, 720-h-i%45) for i in range(60)]
        costs=check(sys.argv[1], w, h, plan)
    if costs['wide']['calls'] >= costs['delta']['calls']:
        raise AssertionError('no joins exercised')
