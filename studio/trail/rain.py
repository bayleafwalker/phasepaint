"""Rain on the flooded bend. Positions are in the full 3840 × 2160 painting."""
import math
import random

import numpy as np


def _merge(rows):
    """Clip, union touching runs of one ink and establish scan order."""
    spans = []
    for y, a, b in sorted(rows):
        if not (0 <= y < 2160 and b > 0 and a < 3840 and b > a):
            continue
        a, b = max(a, 0), min(b, 3840)
        if spans and y == spans[-1][0] and a <= spans[-1][2]:
            spans[-1][2] = max(spans[-1][2], b)
        else:
            spans.append([y, a, b])
    return np.asarray(spans, dtype=np.int32).reshape(-1, 3)


def _landing(rng, level):
    # Banks of the central pool, in thirds. Leave the low stick and the
    # ochre leaf dry. Each strip gets a different foreshortening.
    while True:
        y = rng.uniform(*[(352, 410), (411, 470), (471, 525)][level])
        x = rng.uniform(611 - 1.21*(y-352), 796 + 1.30*(y-352))
        if (x < 626 and 430 < y < 466) or (812 < x < 884 and 476 < y < 509):
            continue
        return round(x*3), round(y*3)


def _rings(draw, rng, x, y, level):
    radius = rng.uniform(11, 18) * (1 + level*.86)
    duration = round(rng.uniform(23, 31) + level*11)
    tilt = .10 + level*.046
    gleam = rng.random()*6.28
    # The crown stays at the landing point. Two beads leave it in opposite
    # directions and fall back under gravity, just inside the growing rim.
    for t in range(3+level*3):
        q = t/(3+level*3)
        h = round(4*q*(1-q)*(2+level*4))
        for side in (-1, 1):
            u = x + side*round(q*(3+level*4))
            draw(t, 2, y-h, u-1, u+2)
            draw(t, 1, y-h+1, u-1, u+1)
    # Rasterise the elliptical wave as partial arcs. Dark trough precedes
    # the gold rim. Widening gaps break up the reflection as the wave dies.
    for t in range(duration):
        q = t/duration
        r = 2+radius*(1-(1-q)**1.55)
        h = max(1, round(tilt*r))
        for j in range(-h, h+1):
            lo = round(r*math.sqrt(max(0., 1-((abs(j)+.5)/h)**2)))
            hi = round(r*math.sqrt(1-(max(0., abs(j)-.5)/h)**2))+1
            for sign in (-1, 1):
                glint = math.sin(gleam + j/h*3.1 + sign*1.35 + .075*t)
                if glint < q*2.35-1.42:
                    continue
                a,b = (x-hi, x-lo) if sign < 0 else (x+lo,x+hi)
                if q < .62:
                    draw(t, 0, y+j+1, a,b)
                draw(t, 2 if glint > .45 and q < .61 else 1, y+j, a,b)


def layers():
    # Rain behind the boughs, thin silver threads across the path, then
    # close drops with a dim tapered tail and a briefly sunlit leading edge.
    for level,(n,count,hits,inks) in enumerate((
        (180,315,49,('526e6b','9bafa0','e8cb9d')),
        (240,390,90,('36545a','779794','ecc58e')),
        (300,330,120,('31545c','6d9396','ffd39b')),
    )):
        rng = random.Random(719+level)
        poses = [[[] for _ in range(n)] for _ in inks]
        for k in range(count):
            if k < hits:
                x,y = _landing(rng,level)
            elif level == 0:
                x,y = round(rng.triangular(650,3310,2130)), rng.randrange(860,1040)
            else:
                x,y = rng.randrange(-260,3840), rng.randrange(*[(0,1),(1020,1630),(1660,2440)][level])
            impact = rng.randrange(n)

            def draw(t, ink, row, a, b):
                poses[ink][(impact+t)%n].append((row,a,b))

            if k < hits:
                _rings(draw,rng,x,y,level)
            speed = (12,25,48)[level]*rng.uniform(.83,1.22)
            streak = round(speed*rng.uniform(.42,.78))
            slope = rng.uniform(.048,.107)
            phase = rng.random()*6.28
            # The last visible streak ends immediately above its own crown.
            # A common gust vanishes at contact so it never offsets the hit.
            for age in range(math.ceil((y-1)/speed)):
                v = y-1-round(age*speed)
                u = x+(y-v)*slope+level*6*(math.sin(phase+.077*age)-math.sin(phase))
                lit = 1510 < u < 2690 and v < 1030
                for j in range(streak):
                    a = round(u+j*slope)
                    ink = int(j < streak*.48 or lit)
                    if j < 2 and lit and k%3 == 0:
                        ink = 2
                    draw(-1-age,ink,v-j,a,a+1+int(level>=1)+int(level==2 and j<streak*.56))
        for color,frames in zip(inks,poses):
            yield color,level,[_merge(f) for f in frames]
