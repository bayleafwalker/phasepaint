"""Grow and thaw frost on demo.png inside an ordinary QFP2 pack. See README.md."""
import argparse
import json
from pathlib import Path
import sys

import numpy as np
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'experiments/longform'))
import paint  # noqa: E402

CELL, BANKS, LANES, SHADES, HALF = 2, 24, 16, 16, 192
OPEN = 65535
SEA = [96, 156, 372, 913, 43200, 1036800]


def mix(a, b):
    """The mixer in ../DEFINITION.md on uint32 arrays."""
    a, b = np.broadcast_arrays(np.asarray(a, np.uint32), np.asarray(b, np.uint32))
    with np.errstate(over='ignore'):
        v = a ^ (b * np.uint32(0x9e3779b1))
        v = (v ^ (v >> np.uint32(16))) * np.uint32(0x85ebca6b)
        v = (v ^ (v >> np.uint32(13))) * np.uint32(0xc2b2ae35)
    return v ^ (v >> np.uint32(16))


def arrivals(where, seed, epoch, density, steps):
    """Renewed growth from ../DEFINITION.md, confined to cells in `where`."""
    h, w = where.shape
    s = mix(mix(seed, epoch & 0xffffffff), epoch >> 32)
    base = mix(s, np.arange(h*w, dtype=np.uint32)).reshape(h, w)
    now = where & (base % 1024 < density)
    out = np.where(now, 0, OPEN)
    for m in range(1, steps):
        c = sum(np.roll(now, d, axis).astype(np.uint32) for axis in (0, 1) for d in (1, -1))
        new = where & ~now & ((mix(base, m) & 15) < c)
        out[new] = m
        now |= new
    return out


def land(rgb):
    """Rock, arch and roofs on demo.png, trimmed at the three waterlines."""
    from PIL import Image
    hue, sat, val = np.asarray(Image.fromarray(rgb).convert('HSV')).astype(int).transpose(2, 0, 1)
    dark = (val < 150) & ((hue > 165) | (sat < 90) | (val < 60))
    dark = ndimage.binary_closing(np.pad(dark, 8, 'edge'), iterations=4)[8:-8, 8:-8]
    r, g, b = rgb.astype(int).transpose(2, 0, 1)
    y, x = np.ogrid[:paint.H, :paint.W]
    dark &= ~((g > r + 8) & (b > r + 8) & (y > 380))  # sea and foam
    dark &= ((x < 625) & (y < 396)) | ((x > 890) & (y < 408 + (x-890)*.085)) | ((x < 375) & (y > 525))
    # The horizon is the same mauve as the low rocks beside it, so follow their outline by hand.
    ridge = np.interp(x[0], *zip((892, 405), (901, 397), (918, 394), (925, 403), (935, 393), (945, 390), (953, 383), (962, 377),
                                 (973, 375), (991, 375), (993, 378), (1003, 379), (1008, 385), (1017, 383), (1026, 377), (1038, 367),
                                 (1055, 367), (1065, 370)))
    above = (x >= 885) & (x < 1066) & (y < ridge)
    dark &= ~above
    labels, _ = ndimage.label(dark)
    size = np.bincount(labels.ravel())
    size[0] = 0
    dark = size[labels] > 3000
    # Lit facets and flowers leave small holes; windows, sky and the path are larger or brighter.
    holes, _ = ndimage.label(~dark)
    size = np.bincount(holes.ravel())
    yellow = ndimage.maximum(((r > 200) & (g > 170) & (b < 120)).astype(int), holes, np.arange(len(size))) > 0
    dark |= (size[holes] < 900) & ~yellow[holes] & ~above
    dark[:, :CELL] = False  # the growth rule wraps; keep the two shores apart
    return dark


def frost_tracks(rgb, where, seed, epoch, period, density):
    """16 tracks change bank in turn, so 24 banks resolve all 384 freeze steps.

    A key holds (freeze bank, thaw bank, shade). Freezing lands on its exact step;
    thawing rounds to the nearest turn of the same track, at most 8 steps away.
    """
    cells = where[::CELL, ::CELL]
    freeze = arrivals(cells, seed, epoch, density, HALF)
    # Three times as many thaw seeds, so the melt closes inside its half of the season.
    thaw = arrivals(cells, int(mix(seed, 1)), epoch, density*3, HALF)
    used = freeze < OPEN
    late = int((used & (thaw == OPEN)).sum())
    lane, fb = freeze % LANES, freeze // LANES
    tb = np.clip((np.minimum(thaw, HALF-1) + HALF - lane + LANES//2) // LANES, HALF//LANES, BANKS - 1)

    # Integers throughout, so grow.mjs reproduces every key.
    light = rgb.astype(np.int64) @ np.array([299, 587, 114])
    grain = (mix(99, np.arange(light.size, dtype=np.uint32)) & 31).reshape(light.shape)
    shade = np.minimum((light*115 + grain*100000) // 1600000, SHADES-1)
    level = np.arange(SHADES)[:, None]
    ink = (np.array([96, 122, 158, 150]) + (np.array([148, 128, 96, 80])*level*2 + SHADES-1) // (2*SHADES-2)).astype(np.uint8)

    pair = fb*(BANKS-HALF//LANES+1) + tb - HALF//LANES
    pairs = HALF//LANES*(BANKS-HALF//LANES+1)
    if pair[used].min() < 0 or pair[used].max() >= pairs:
        raise AssertionError('season outside its key range')
    ramp = np.zeros((BANKS, pairs*SHADES, 4), np.uint8)
    for f in range(HALF//LANES):
        for t in range(HALF//LANES, BANKS):
            at = (f*(BANKS-HALF//LANES+1) + t - HALF//LANES)*SHADES
            ramp[f:t, at:at+SHADES] = ink

    def grow(a):
        return a.repeat(CELL, 0).repeat(CELL, 1)
    own, key, lanes = grow(used) & where, grow(pair)*SHADES + shade, grow(lane)
    step = np.arange(384)
    tracks = []
    for j in range(LANES):
        pos = np.flatnonzero(own & (lanes == j))
        if len(pos):
            tracks.append((pos, key.ravel()[pos], ramp.reshape(BANKS, -1, 1, 4), (step-j) // LANES % BANKS * 16, period))
    return tracks, dict(cells=int(used.sum()), reach=round(float(used.sum()/cells.sum()), 4), late=late,
                        frozenBy=int(freeze[used].max()), thawedBy=int(np.minimum(thaw, HALF)[used].max())+HALF)


def growth_file(where, sea, seed, period, density):
    """GR01: settings and the land as runs, then the painting without frost. See README.md."""
    edge = np.flatnonzero(np.diff(np.r_[0, where.ravel().astype(np.int8), 0]))
    start, stop = edge[::2], edge[1::2]
    runs = np.stack([np.diff(start, prepend=0), stop-start], -1).astype('<u4')
    return b'GR01' + paint.words(seed, period, density, len(runs)) + runs.tobytes() + sea


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('output', type=Path)
    p.add_argument('--seed', type=int, default=11)
    p.add_argument('--epoch', type=int, default=0)
    p.add_argument('--period', type=int, default=1536, help='ticks per season at 12 per second')
    p.add_argument('--density', type=int, default=3, help='seeds per 1,024 cells')
    p.add_argument('--growth', type=Path, help='also write every season as one GR01 file')
    a = p.parse_args()
    rgb = paint.read(ROOT / 'demo.png', 'RGB')
    where = land(rgb)
    frost, facts = frost_tracks(rgb, where, a.seed, a.epoch, a.period, a.density)
    mask = paint.cove(rgb)
    sea = list(paint.edge_tracks(rgb, mask)) + list(paint.lights(rgb, ~ndimage.binary_dilation(mask, iterations=1), SEA))
    kept = []
    for pos, keys, *rest in sea:
        free = ~where.ravel()[pos]
        if free.any():
            kept.append((pos[free], keys[free], *rest))
    payload = paint.pack(rgb, kept + frost)
    bare = paint.pack(rgb, kept)
    if a.growth:
        a.growth.write_bytes(growth_file(where, bare, a.seed, a.period, a.density))
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.output.write_bytes(payload)
    print(json.dumps(dict(facts, bytes=len(payload), withoutFrost=len(bare),
                          tracks=len(kept)+len(frost))))


if __name__ == '__main__':
    main()
