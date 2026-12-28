"""Compile one opaque still to independently timed, editable lighting tracks."""
import argparse
import gzip
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image
from scipy import ndimage

W, H = 1720, 720
DURATIONS = [96, 156, 372, 913, 43200, 1036800]


def words(*v):
    return struct.pack('<' + 'I'*len(v), *v)


def clusters(rgb, k):
    """Deterministic RGB k-means on a bounded sample. No persistent model."""
    pixels = rgb.reshape(-1, 3).astype(np.float32)
    train = pixels[::37]
    centers = [train[0]]
    distance = np.full(len(train), np.inf)
    for _ in range(k-1):
        distance = np.minimum(distance, ((train-centers[-1])**2).sum(1))
        if distance.max() == 0:
            break
        centers.append(train[distance.argmax()])
    centers = np.array(centers)
    def nearest(x):
        return ((centers**2).sum(1) - 2*x@centers.T).argmin(1)
    for _ in range(10):
        labels = nearest(train)
        for i in range(len(centers)):
            members = train[labels == i]
            if len(members):
                centers[i] = members.mean(0)
    return nearest(pixels).reshape(H, W), centers


def edges(rgb, mask):
    """Exchange one pixel at either end of a run. Keep both pairs together."""
    groups, _ = ndimage.label(mask)
    for y, row in enumerate(mask):
        ends = np.flatnonzero(np.diff(np.r_[False, row, False]))
        for left, end in ends.reshape(-1, 2):
            if end-left < 4 or left < 2 or end > W-2 or row[left-2] or row[end+1]:
                continue
            # Keep neighbours on the same branch close in phase.
            delay = (int(groups[y, left])*5 + y//5) % 16
            for x, other, side in [(left, left-1, 0), (end, end-1, 0),
                                   (left-1, left, 8), (end-1, end, 8)]:
                yield y*W+x, tuple(rgb[y, other]), (delay+side)%16


def edge_tracks(rgb, mask):
    samples = list(edges(rgb, mask))
    # One bank for each actual neighbour colour. Split on true-colour inputs.
    inks = sorted({c for _, c, _ in samples})
    if len(inks) > 256*32:
        raise ValueError('too many edge colours, narrow the stencil')
    for start in range(0, len(inks), 256):
        lookup = {c:i for i, c in enumerate(inks[start:start+256])}
        pairs = [(p, 16*lookup[c]+phase) for p,c,phase in samples if c in lookup]
        ramp = np.zeros((len(lookup), 16, 4), np.uint8)
        ramp[:, :, :3] = np.array(list(lookup))[:, None]
        ramp[:, 2:7, 3] = 255
        yield (*np.array(pairs).T, ramp, np.arange(384)//24, 97)


def lights(rgb, free, periods):
    labels, centers = clusters(rgb, len(periods))
    # Less saturated shadows carry the slower sky changes.
    for rank, i in enumerate(np.argsort(-centers.mean(1))):
        region = (labels == i) & free
        pos = np.flatnonzero(region)
        if not len(pos):
            continue
        y, x = divmod(pos, W)
        # Clustered, tapered strokes. The long exposure is coherent.
        hue = centers[i]
        cold = hue[2] > hue[0] or hue[1] > hue[0]
        ink = [160, 247, 255] if cold else [255, 220, 136]
        if rank >= 4:
            ink = [22, 24, 81]
        levels = ndimage.distance_transform_edt(region)[y, x].clip(1, 4).astype(int)-1
        # Never cut a continuous highlight into rectangular clock regions.
        phase = np.zeros(len(x), int)
        if rank < 2:
            shapes, _ = ndimage.label(region)
            ids = shapes[y,x]
            phase = ids*7 % 16
            # Keep large connected masses quiet while small flecks glitter.
            levels[np.bincount(ids)[ids] > 2048] = 0
        # 24 banks interleave the 16 phase offsets into 384 samples.
        t = np.arange(24)[:, None] + np.arange(16)[None, :]*24
        pulse = np.sin(np.pi*t/384)**(8 if rank < 2 else 2)
        ramp = np.empty((24, 4, 16, 4), np.uint8)
        ramp[..., :3] = ink
        strength = [64, 46, 26, 22, 52, 60][rank]
        ramp[..., 3] = np.rint(pulse[:, None, :]*np.arange(1,5)[None,:,None]*strength/4)
        ticks = np.arange(384)
        steps = (ticks%24)*16+ticks//24
        if not phase.any():
            # Reuse equivalent steps so held light needs no redraw.
            alpha = ramp[steps//16,:,steps%16,3]
            _, first, inverse = np.unique(alpha, axis=0, return_index=True, return_inverse=True)
            steps = steps[first[inverse.ravel()]]
        yield pos, 16*levels+phase, ramp, steps, periods[rank]


def pack(rgb, tracks):
    # QFP2 delta addresses, 16-bit keys, untouched true-colour plate.
    plate = np.full((H, W, 4), 255, np.uint8)
    plate[:, :, :3] = rgb
    n = len(tracks)
    if not 1 <= n <= 64:
        raise ValueError('expected 1..64 tracks')
    out = bytearray(b'QFP2'+words(2+4*n, 0, 6+H*W)+b'QFP1'+words(W,H,384,n,0)+plate.tobytes())
    for pos, keys, ramp, steps, duration in tracks:
        order = np.argsort(pos)
        width = ramp.size//(4*(24 if ramp.ndim == 4 else 1))
        out += words(0,3,len(pos),width,ramp.size//(4*width))
        out += words(5,len(pos))+np.diff(pos[order], prepend=0).astype('<u4').tobytes()
        out += words(2,len(pos))+keys[order].astype('<u2').tobytes()
        out += words(0,ramp.size//4+384)+ramp.tobytes()+steps.astype('<u4').tobytes()
    tail = bytes(384*4)+b'CLKS'+words(*(t[-1] for t in tracks))+b'TINT'+words(*([1]*n))
    return gzip.compress(out+words(0,len(tail)//4)+tail, compresslevel=6, mtime=0)


def read(path, mode):
    with Image.open(path, formats=['PNG']) as im:
        if im.size != (W,H) or im.convert('RGBA').getextrema()[3] != (255,255):
            raise ValueError('expected opaque 1720x720 PNG')
        return np.asarray(im.convert(mode))


def cove(rgb):
    r,g,b = rgb.astype(int).transpose(2,0,1)
    y,x = np.ogrid[:H,:W]
    reflection = (y >= 362) & (y < 592) & (x > 278) & (x < 746) & (r > 175) & (g > b+22)
    grass = (y > 524) & (x < 216) & (r > 135) & (g > b+25)
    return reflection | grass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plate', type=Path)
    parser.add_argument('output', type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--cove', action='store_true', help='reflection and cliff grass on demo.png')
    group.add_argument('--mask', type=Path, help='white marks the moving silhouette')
    parser.add_argument('--ticks', type=int, nargs=6, help='six exact periods, bypassing near-repeat search')
    args = parser.parse_args()
    if args.ticks is None:
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'directions'))
        from periods import search_within_three_percent
        fast = search_within_three_percent(DURATIONS[:3])['periods']
        args.ticks = fast + DURATIONS[3:]
    if any(not 1 <= t < 2**32 for t in args.ticks):
        parser.error('period outside 1..4294967295')
    rgb = read(args.plate, 'RGB')
    mask = cove(rgb) if args.cove else read(args.mask,'L') >= 128 if args.mask else np.zeros((H,W),bool)
    tracks = list(edge_tracks(rgb, mask))
    if (args.mask or args.cove) and not tracks:
        parser.error('no eligible edges')
    free = ~ndimage.binary_dilation(mask, iterations=1)
    tracks.extend(lights(rgb, free, args.ticks))
    payload = pack(rgb, tracks)
    with args.output.open('xb') as f:
        f.write(payload)
    print(json.dumps(dict(bytes=len(payload), tracks=[(len(t[0]),t[-1]) for t in tracks])))


if __name__ == '__main__':
    main()
