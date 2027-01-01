"""Count flashes at any reachable tick of a QFP1/QFP2 painting. Definitions: DEFINITION.md.

Each pixel must follow one palette track. Packs with sprites, displacement or overlapping tracks are refused.
"""
import gzip
import json
import math
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'longform'))
from alltime import all_time_maximum  # noqa: E402

W, H, LIMIT = 1720, 720, 6


def expand(raw):
    """QFP2 blocks to QFP1 words (sdk/media/QFP.md)."""
    if raw[:4] == b'QFP1':
        return np.frombuffer(raw, '<u4')
    if raw[:4] != b'QFP2':
        raise ValueError('not a QFP painting')
    out, at = [], 8
    for _ in range(int.from_bytes(raw[4:8], 'little')):
        kind, n = np.frombuffer(raw, '<u4', 2, at)
        n = int(n)
        at += 8
        size = {0: 4*n, 1: 1024+n, 2: 2*n, 3: 4*n, 4: 4*n, 5: 4*n}.get(int(kind))
        if size is None:
            raise ValueError(f'block kind {kind} is not supported here')
        body = raw[at:at+size]
        at += size
        if kind == 1:
            block = np.frombuffer(body, '<u4', 256)[np.frombuffer(body, 'u1', n, 1024)]
        elif kind == 2:
            block = np.frombuffer(body, '<u2').astype('<u4')
        else:
            block = np.frombuffer(body, '<u4')
            if kind in (3, 4):
                columns = block.reshape(int(kind), -1).copy()
                if kind == 3:
                    columns[0] = np.cumsum(columns[0], dtype='<u4')
                block = columns.T.ravel()
            if kind == 5:
                block = np.cumsum(block, dtype='<u4')
        out.append(block)
    if at != len(raw):
        raise ValueError('surplus bytes')
    return np.concatenate(out)


def read(path):
    raw = Path(path).read_bytes()
    w = expand(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)
    count, sprites = int(w[4]), int(w[5])
    plate, at, tracks = w[6:6+W*H], 6+W*H, []
    for _ in range(count):
        n, width, banks = map(int, w[at:at+3])
        at += 3
        ends = np.cumsum([at, n, n, width*banks, 384])
        pos, key, ramp, steps = (w[a:b] for a, b in zip(ends, ends[1:]))
        tracks.append([pos.astype(np.int64), key.astype(np.int64), ramp.reshape(banks, width), steps.astype(np.int64)])
        at = int(ends[-1])
    if sprites or w[at:at+384].any():
        raise ValueError('sprites are not supported')
    at += 384
    tail, hz = w[at:], 12
    timing, tint = [(384, 1, 0, 384)]*count, [0]*count
    while len(tail):
        tag = tail[:1].tobytes()
        if tag == b'CLKS':
            timing, tail = [(int(m), 1, 0, 384) for m in tail[1:1+count]], tail[1+count:]
        elif tag == b'TINT':
            tint, tail = tail[1:1+count].tolist(), tail[1+count:]
        elif tag == b'LF01':
            hz, timing, tail = int(tail[1]), [tuple(map(int, r)) for r in tail[2:].reshape(-1, 4)], tail[:0]
        else:
            raise ValueError(f'section {tag} is not supported')
    owned = np.zeros(W*H, bool)
    for pos, *_ in tracks:
        if owned[pos].any():
            raise ValueError('tracks overlap')
        owned[pos] = True
    return hz, plate, tracks, timing, tint


def channels(ink):
    return ink[..., None].astype('<u4').view('u1').reshape(*ink.shape, 4).astype(np.int64)


def luminance(rgb):
    v = rgb/255
    v = np.where(v <= .04045, v/12.92, ((v+.055)/1.055)**2.4)
    return v @ np.array([.2126, .7152, .0722])


def chains(lum):
    """Longest alternating chain along axis 0, for every column."""
    up = np.zeros(lum.shape, np.int8)
    down = up.copy()
    for b in range(1, len(lum)):
        change = lum[b]-lum[:b]
        ok = (np.abs(change) >= .1-1e-12) & (np.minimum(lum[b], lum[:b]) < .8)
        up[b] = np.where(ok & (change > 0), down[:b]+1, 0).max(0)
        down[b] = np.where(ok & (change < 0), up[:b]+1, 0).max(0)
    return np.maximum(up, down).max(0)


def analyse(path):
    hz, plate, tracks, timing, tint = read(path)
    most, bound, tables, ever, exact = 0, 0, [], 0, 0
    for (pos, key, ramp, steps), (m, step, offset, slots), blend in zip(tracks, timing, tint):
        period = m//math.gcd(m, step)
        t = np.arange(period, dtype=np.int64)
        # Products fit: m and step are below 2^32 and every shipped period is far smaller.
        phase = steps[((t*step+offset) % m*slots//m)*384//slots]
        flips = (phase != np.roll(phase, -1)).astype(np.int64)
        full, rest = divmod(hz, period)
        run = np.cumsum(np.r_[0, flips, flips[:rest]])
        changes = int(full*flips.sum() + (run[rest:rest+period]-run[:period]).max())
        bound = max(bound, changes)
        if changes <= LIMIT:
            tables.append(np.zeros(1, np.int64))  # cannot fail at any tick
            continue
        exact += 1
        pairs, weight = np.unique(np.stack([key, plate[pos].astype(np.int64) if blend else key*0]), axis=1, return_counts=True)
        poses, index = np.unique(phase, return_inverse=True)
        q = pairs[0]
        ink = channels(ramp[poses[:, None]//16, q//16*16 + (q+poses[:, None]) % 16])
        rgb = ink[..., :3]
        if blend:
            alpha = ink[..., 3:]
            rgb = (rgb*alpha + channels(pairs[1])[..., :3]*(255-alpha) + 127)//255
        lum = luminance(rgb)
        moving = np.ptp(lum, axis=0) >= .1-1e-12
        lum, weight = lum[:, moving], weight[moving]
        table, hit = np.zeros(period, np.int64), np.zeros(len(weight), bool)
        for start in range(period) if len(weight) else ():
            k = chains(lum[index[(start+np.arange(hz+1)) % period]])
            most = max(most, int(k.max()))
            table[start] = weight[k > LIMIT].sum()
            hit |= k > LIMIT
        tables.append(table)
        ever += int(weight[hit].sum())
    # Pixels are disjoint, so per-clock counts add; the solver joins them over every reachable tick.
    worst = all_time_maximum(tables)
    return dict(file=str(path), hz=hz, tracks=len(tracks), jointPeriod=math.lcm(*(m//math.gcd(m, s) for m, s, *_ in timing)),
                mostChangesPerSecond=bound, tracksCounted=exact, mostTransitionsCounted=most,
                failing=worst.changes, failingAt=worst.tick, failingEver=ever)


if __name__ == '__main__':
    for name in sys.argv[1:]:
        try:
            print(json.dumps(analyse(name)))
        except ValueError as e:
            print(json.dumps(dict(file=name, refused=str(e))))
