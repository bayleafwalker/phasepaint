"""Rain on the flooded bend. Positions are in the full 3840 × 2160 painting."""
from math import ceil, cos, pi, sin, sqrt, tau
import random

import numpy as np


# Ink order from shadow to sky glint. The last two planes have a distinct
# reflected peach beside the silver thread of water.
PLANES = (
    (180, 1910, 144, ('43575a', '687f78', '9daea0', 'ffe3ae')),
    (240, 2180, 210, ('303d4a', '3d6168', '82a2a3', 'e9bc85', 'fff1cd')),
    (300, 2350, 235, ('252f42', '31505c', '73979d', 'e2ae74', 'ffebb0')),
)


def _merge(rows):
    """Clip the ink, then union even nested and touching runs."""
    y, a, b = rows.T
    valid = (y >= 0) & (y < 2160) & (b > 0) & (a < 3840) & (b > a)
    # Padded row stride leaves an untouched sentinel between adjacent rows.
    start = y[valid]*4096 + np.maximum(0, a[valid])
    end = y[valid]*4096 + np.minimum(3840, b[valid])
    order = start.argsort()
    start, end = start[order], np.maximum.accumulate(end[order])
    split = np.flatnonzero(start[1:] > end[:-1])+1
    if not len(start):
        return np.empty((0, 3), dtype=np.int32)
    a, b = start[np.r_[0, split]], end[np.r_[split-1, len(end)-1]]
    return np.column_stack((a//4096, a%4096, b%4096))


def _landing(rng, level):
    # Banks of the central pool in thirds. Leave the low stick and the
    # ochre leaf dry, allowing extra space for widening near-field ripples.
    while True:
        y = rng.uniform(*[(352, 410), (411, 470), (471, 525)][level])
        x = rng.uniform(611 - 1.21*(y-352), 796 + 1.30*(y-352))
        if (x < 626 and 430 < y < 466) or (804 < x < 891 and 474 < y < 511):
            continue
        return round(x*3), round(y*3)


def _splash(draw, rng, x, y, level, ring):
    """Crown, ballistic spray and broken elliptical waves around one point."""
    glint = rng.random()*tau
    size = rng.uniform(.72, 1.30)*(1 + .68*level)
    # A contact dimple expands, then the centre rebounds. The beads launch
    # outward and fall at slightly different instants.
    for j in range(2+level):
        side = 1 if j%2 else -1
        height = rng.uniform(2, 6)*size
        length = rng.uniform(2, 7)*size
        life = round(3+1.6*sqrt(height))
        for t in range(life):
            q = t/life
            h = round(4*q*(1-q)*height)
            u = x + side*round(q*length)
            draw(t, -1 if q < .66 else 2, y-h, u-1, u+2)
            draw(t, 2, y-h+1, u-1, u+1)
            if t < 3 and ring:
                draw(t, 0, y+1, u-3, u+4)
    if not ring:
        return
    radius = 19*size
    tilt = .093 + .051*level
    duration = round(rng.uniform(24, 34) + level*11)
    # A second, smaller crest follows heavy impacts. At grazing angles a
    # dark reflection of the trees sits just below a strip of reflected sky.
    for delay, gain in [(0, 1.), (7, .69)]:
        if delay and size < 2.26:
            break
        for t in range(round(duration*gain)):
            q = t/(duration*gain)
            r = 2+radius*gain*(1-(1-q)**1.37)
            h = max(1, round(tilt*r))
            for j in range(-h, h+1):
                lo = round(r*sqrt(max(0., 1-((abs(j)+.5)/h)**2)))
                hi = round(r*sqrt(1-(max(0., abs(j)-.5)/h)**2))+1
                for sign in (-1, 1):
                    shine = sin(glint+j/h*3.1+sign*1.35+.062*t)
                    if shine < q*2.35-1.42+.32*bool(delay):
                        continue
                    a,b = (x-hi, x-lo) if sign < 0 else (x+lo,x+hi)
                    if q < .69:
                        draw(delay+t, 0, y+j+1, a,b)
                    ink = 2 if q > .62 else (-1 if shine > .59 else -2)
                    draw(delay+t, ink, y+j, a,b)


def _drips(poses, rng, level, n):
    # Hand-picked tips overhanging the path. Light gathers on the bead
    # before it comes free. Detached drops pick up speed under the branches.
    tips = [(72,195),(146,171),(221,95),(282,152),(325,202),(368,221),
            (421,178),(464,143),(497,183),(539,102),(595,83),(748,117),
            (893,158),(957,183),(1012,128),(1046,176),(1138,201),(1219,93)]
    for tx,ty in tips[level::3]:
        x,y = 3*tx,3*ty
        start = rng.randrange(n)
        for k in range(level+2):
            release = start + k*n//(level+2) + rng.randrange(12)
            for t in range(-28, 37):
                age = max(t, 0)
                v = y+round(.88*age*age)
                u = x-round(.069*age*age)
                if v > 1070+level*214:
                    break
                r = 1+int(t>-16)+int(level==2 and t>-9)
                frame = (release+t)%n
                tail = max(0, 7+t//3) if t<0 else round(age*.73+7)
                for j in range(tail):
                    width = max(1, round(r*sqrt(1-(2*j/tail-1)**2)))
                    a = u+round(.07*j)
                    poses[2][frame].append((v-j,a-width,a+width))
                if tail > 3:
                    poses[-1][frame].append((v-2,u-r,u+1))


def _threads(poses, rng, level, n, count, hits):
    """Trace backward from the exact landing so wind never loses a contact."""
    rows = []
    for k in range(count):
        if k < hits:
            x,y = _landing(rng,level)
        else:
            x = rng.randrange(-390,3860)
            y = rng.randrange(*[(860,1110),(1120,1650),(1660,2530)][level])
        # Moving curtains of rain. The pressure maximum moves across the
        # whole path and breaks into narrower bands at the margins.
        while True:
            impact = rng.randrange(n)
            phase = impact*tau/n + x*.00155 + level*.86
            pressure = .57+.23*sin(phase)+.17*cos(3*phase+x*.0031)
            if rng.random() < pressure:
                break

        def draw(t,ink,row,a,b):
            poses[ink][(impact+t)%n].append((row,a,b))

        if k < hits or (level and y < 2150 and rng.random() < .22):
            _splash(draw,rng,x,y,level,k<hits)

        speed = (12.8,25.3,46.)[level]*rng.uniform(.81,1.24)
        length = max(3,round(speed*rng.uniform(.51,.91)))
        slope = rng.uniform(.041,.125)
        front = rng.random()
        # Integrate the same periodic wind over the exposure as well as over
        # the flight. Its derivative sets the local angle of each streak.
        gust = (.081+.052*pressure)*speed*n/tau
        for age in range(ceil((y-1)/speed)):
            v = y-1-round(age*speed)
            angle = phase-age*tau/n
            u = x+(y-v)*slope+gust*(cos(angle)-cos(phase))
            lean = slope+gust*tau/(speed*n)*sin(angle)
            if u < -14 or u >= 3854 or v >= 2160+length:
                continue
            # Sun catches the leading edge against the canopy. Against
            # bright sky the same water reads by its refracted dark contour.
            light = 1-abs(u-2240+.27*(v-830))/750-abs(v-658)/1560
            bright = light > .39 and v < 1160
            flash = front+.19*sin(angle*3+v*.013)
            core = (0 if bright and flash < .49 else
                    -1 if bright and flash > .88 else
                    2 if flash > .23 else 1)
            width = 1+int(level>0)+int(level==2 and front>.31)
            rows.append(((impact-1-age)%n,v,u,lean,length,width,core))
    # Vectorise the stroke rasterizer. Group by ink and sample, then merge
    # with the much smaller crown strokes, without millions of Python tuples.
    a = np.asarray(rows)
    for length in np.unique(a[:,4]).astype(int):
        frame,v,u,lean,_,width,core = a[a[:,4]==length].T
        j = np.arange(length)
        row = v[:,None]-j
        left = np.rint(u[:,None]+j*lean[:,None])
        right = left+np.where(j < length*.54, width[:,None], 1)
        ink = np.where(j < length*.48, core[:,None], 1)
        key = ((ink%len(poses))*n+frame[:,None]).astype('i4').ravel()
        spans = np.stack((row,left,right),axis=-1).reshape(-1,3).astype('i4')
        order = key.argsort()
        edges = np.searchsorted(key[order], np.arange(len(poses)*n+1))
        spans = spans[order]
        for k in np.flatnonzero(np.diff(edges)):
            yield k//n,k%n,spans[edges[k]:edges[k+1]]


def layers():
    for level,(n,count,hits,inks) in enumerate(PLANES):
        rng = random.Random(719+level)
        poses = [[[] for _ in range(n)] for _ in inks]
        _drips(poses,rng,level,n)
        groups = [[[] for _ in range(n)] for _ in inks]
        for ink,t,spans in _threads(poses,rng,level,n,count,hits):
            groups[ink][t].append(spans)
        for color,frames,threads in zip(inks,poses,groups):
            yield color,level,[_merge(np.concatenate([np.asarray(f,'i4').reshape(-1,3),*g]))
                               for f,g in zip(frames,threads)]
