"""The lamplighters. One minute from the fern bank to the bend, in world pixels."""
from math import cos, sin, tau, exp, floor
import numpy as np
from PIL import Image, ImageDraw


# All visible runs come from one opaque stencil. This keeps fine highlights
# and occluding coats intact where the walkers and their reflections meet.
INKS = ('363536', '514648', '63443d', '813939', 'b65942', '324c49',
        '326362', '70907c', 'a37751', 'd8924f', 'ffc168', 'fff3b1','eb945a','517370',
        '407663', '628872', 'b98e71', 'ebbb88', 'b0b989')
POSES = 3600


def _path(time, companion):
    t = time * 1.28
    depth = 1 / (1 + t / 16)
    y = 832 + 328 * depth ** 1.36
    x = (1390 + 1080 * (1 - exp(-t / 14)) - 19 * exp(-((t - 17) / 5.3) ** 2)
         + (8 - 19 * companion) * depth)
    return x, y, (y - 819) * (.59 - .057 * companion)


def _walk(seconds, companion):
    t = (seconds + 8.6 - 2.24 * companion) % 60
    if t >= 39:
        return None
    x, y, height = _path(t, companion)
    if x <= 1520 or x >= 2438:
        return None
    rate = .81 + .046 * companion
    return x, y, height, tau*t*rate, companion, t, rate


def _figure(draw, person, x0, y0, lights, contacts):
    x, y, height, phase, second, t, rate = person
    s = height / 100
    step, sway = sin(phase), cos(phase)
    bob = 1.6 * step**2
    side = -1 if second else 1
    # The second walker carries the light in the other hand.
    coat, fold, edge = (6, 7, 8) if second else (4, 5, 10)
    def pt(a, b):
        return round(x - x0 + a*s), round(y - y0 + (b-100)*s)

    def shape(c, *p):
        draw.polygon([pt(a, b) for a, b in zip(p[::2], p[1::2])], fill=c)

    def line(c, width, *p):
        draw.line([pt(a, b) for a, b in zip(p[::2], p[1::2])],
                  fill=c, width=max(1, round(width*s)))

    def oval(c, a, b, rx, ry):
        draw.ellipse([pt(a-rx, b-ry), pt(a+rx, b+ry)], fill=c)

    # Damp heel shadows. A planted foot travels backwards in local space
    # while its twin clears the ground and swings into the next stride.
    legs = []
    for sign in (-1, 1):
        # Fix each ankle to a world coordinate for the entire stance.
        offset = .5 if sign < 0 else 0
        cycle = t*rate + offset
        age = cycle - floor(cycle)
        heel = t - age/rate
        fx, fy, fh = _path(heel+.26/rate, second)
        fx += sign*.04*fh
        if age < .46:
            contacts.append((fx,fy,s,age/.46))
        swing = max(0, (age-.54)/.46)
        lift = sin(swing*tau*.5)
        blend = swing*swing*(3-2*swing)
        nx, ny, nh = _path(heel+1.26/rate, second)
        ankle = (fx-x+(nx+sign*.04*nh-fx)*blend)/s
        level = 99 + (fy-y+(ny-fy)*blend)/s - 7*lift
        ground = level + 7*lift + 1
        if lift < .64:
            # Keep a falloff under both soles even beyond the last
            # puddle. The rear edge breaks up across the sunlit grit.
            oval(9, ankle-4, ground+2, 10-6*lift, 1.6-lift)
            line(9, 1, ankle-17, ground+4, ankle-11, ground+4)
            oval(3, ankle-1, ground+1, 7-4*lift, 1.4-lift)
            oval(2, ankle+1, ground, 6-4*lift, 1.4-lift)
        if lift < .24:
            oval(1, ankle+1, ground, 4.7, .85)
        legs.append((ground, sign, ankle, level, lift))
    for _, sign, ankle, level, lift in sorted(legs):
        knee = sign*2 + 5*lift + ankle*.46
        line(1, 6, sign*5, 62, knee, 81, ankle, level)
        line(2, 2, knee-1, 81, ankle-1, level-2)
        shape(1, ankle-3, level-7, ankle+2, level-7,
              ankle+2, level-3, ankle+5, level-2-lift*2,
              ankle+5, level+1-lift*2, ankle-3, level+1)
        line(9, .8, ankle+2, level-1-lift, ankle+4, level-1-lift)
    # Backlit travelling cloak, hood lifted slightly as the leg extends.
    y += bob*s
    lean = 1.2*sway
    gust = sin(phase*.39) + .43*sin(phase*1.41)
    hem = 2.5*sin(phase-.58) + 1.9*gust + (3 if second else 0)
    shape(1, -8, 19, -16, 25, -19, 51, -22+hem, 71, -15, 73,
          -7, 72, -4, 75, 12, 72, 17, 69, 13, 35, 10, 22)
    shape(coat, -8, 20, -14, 26, -16, 49, -19+hem, 69, -11, 72,
          -5, 70, 2, 73, 15, 68, 11, 34, 8, 22)
    shape(fold, -6, 22, -13, 28, -11, 38, -16+hem, 67, -11, 66, -4, 37,
          0, 29, 2, 47, 6, 68, 12, 66, 9, 30)
    shape(3 if not second else 2, -3, 29, -7, 60, -8, 71, -3, 68, 0, 45)
    line(edge, 1.15, 9, 25, 12, 32, 13, 44)
    line(edge, .8, 8, 69, 15, 67, 14, 64)
    # The wet edge folds under, catching the lantern when it swings in.
    line(13 if not second else 8, .8, -18+hem, 67, -11, 70, -5, 68)
    line(3 if not second else 2, 1, 5, 42, 4+hem*.48, 61, 6, 69)
    # Satchel and brass toggle.
    line(1, 2.6, 9, 21, -11, 49)
    line(9, 1, 9, 22, -10, 47)
    shape(1, -15, 43, -4, 45, -5, 56, -17, 55)
    shape(3, -15, 44, -5, 46, -6, 54, -15, 53)
    line(9, 1.2, -15, 46, -12, 50, -6, 48)
    oval(11, -11, 50, .65, .9)
    if second:
        line(1, 8, -11, 35, 7, 37)
        line(9, 5, -11, 34, 7, 36)
        for dx in (-8,4):
            line(2, 2, dx, 31+(dx+8)/9, dx-1, 38+(dx+8)/9)
    # Cowl and rain collar. The peak points toward the far bend.
    y -= .5*bob*s
    glance = exp(-((t-11.7)/.81)**2)
    x += (lean-2.6*glance)*s
    y += (.75*sin(phase-.27)+glance)*s
    # Loose scarf tail follows the shoulder with a delayed gust.
    tail = -22 + 3*gust
    shape(3, -5, 23, -15, 29, tail, 36, tail-4, 33+gust, -16, 25)
    line(13, 1, -6, 23, -15, 27, tail-2, 34+gust)

    shape(1, -11, 23, -8, 17, -8, 8, -4, 2, 2, 0, 8, 3, 11, 10,
          9, 16, 8, 19, 13, 25, -3, 30, -14, 26)
    shape(coat, -10, 23, -6, 15, -7, 9, -3, 3, 3, 1, 9, 6, 9, 12,
          5, 19, 10, 23, -1, 27)
    shape(fold, -5, 9, -2, 3, 4, 3, 8, 8, 4, 6, -1, 13, 1, 18)
    line(edge, 1, -4, 4, 1, 1, 6, 3, 9, 7)
    line(9, .9, 9, 11, 7, 16)
    line(fold, 1.4, -11, 23, -2, 26, 10, 21)
    line(13, 1.15, -10, 23, -4, 26, 6, 24, 10, 21)
    if glance > .15:
        shape(1, -6, 10, -6+6*glance, 13, -5, 18)
        line(9, .8, -7, 13, -6+3*glance, 15)
    x, y = person[0], person[1] + bob*s
    # An outstretched elbow supports the lantern. The handle moves with
    # the hand, the lamp underneath lags behind by part of a stride.
    grip = side*(24+2.7*step)
    gy = 46-1.4*sway
    line(1, 6.4, side*11, 28, side*16, 43, grip, gy)
    line(fold, 3.4, side*11, 28, side*16, 41, grip-2*side, gy-1)
    line(9, 1, side*17, 43, grip, gy+1)
    a, b = grip-2.1*sway, gy+13
    line(1, 1, a-4, b-6, grip-1, gy, grip+1, gy, a+4, b-6)
    oval(9, grip, gy, 1.5, 1.4)
    shape(1, a-6, b-5, a, b-9, a+6, b-5, a+4, b+7, a-4, b+7)
    shape(10, a-4, b-4, a+4, b-4, a+3, b+5, a-3, b+5)
    oval(11, a, b, 3.2, 4.7)
    flame = sin(phase*3.4) + .53*sin(phase*7.7)
    oval(12, a+.35*flame, b+.5+flame*.36, 1.9, 3.5-.46*flame)
    line(13, 1, a-3, b+5, a+3, b+5)
    line(9, .9, a-3, b-3, a-2, b+4)
    line(11, 1, a-4, b-5, a+3, b-5)
    lights.append((x+a*s, y+(b-100)*s, s, phase))


def _shine(draw, lights, contacts, x0, y0, t):
    turn = t*tau/60
    for x, y, s, age in contacts:
        if y < 965:
            continue
        for dx,dy,width,tone in [(4,2,6,3),(8,3,4,9),(11,5,3,9)]:
            left=round(x-x0-dx*s)
            row=round(y-y0+dy*s)
            draw.line((left,row,left+round(s*width),row),fill=tone)
        r = (2+age*15)*s
        cy = round(y-y0+1)
        cx = round(x-x0)
        bounds = (cx-round(r),cy-round(r*.2),cx+round(r),cy+round(r*.2))
        draw.arc(bounds, 12, 118-age*80, fill=14)
        draw.arc(bounds, 150+age*28, 206, fill=9)
    for x, y, s, phase in lights:
        # Wet gravel below the lamp retains a broken, foreshortened streak.
        # Sample fixed pools in world space. Only the light and ripples
        # travel, so a glint stays on its patch of gravel as the arm swings.
        start = y+46*s
        reach = 58*s
        for row in range(round(start),round(start+reach)):
            u = (row-start)/reach
            wet = sin(row*.29) + .64*cos(row*.81) + .31*sin(row*2.7+turn*9)
            if wet < .16 + .58*u:
                continue
            drift = sin(row*.19+turn*7)*2 + sin(row*.062)*3
            cx = x + drift + (x-2200)*u*.019
            half = (1-u*.72)*s*(3.6+2.3*cos(row*.42))
            level = (1-u)*min(1,s)*(.74+.26*sin(turn*13+row*.43))
            if level < .12:
                continue
            j = row-y0
            for dx, frac, shade in ((-1.6,.38,9),(1.2,.29,9),(0,.70,10),(.1,.24,11)):
                if level+.13*sin(row*2.1+dx*4) < (shade-8)*.21:
                    continue
                gx = round(cx-x0+dx*half)
                r = round(half*frac)
                draw.line((gx-r,j,gx+r,j),fill=shade)


# Per-ink colour keys. At the fern bank warm highlights resolve last.
# In the bend the coats lose contrast before the lanterns disappear.
_CLEAR = tuple(range(15))
_FERN = (0, 6, 14, 14, 14, 15, 6, 15, 16, 16, 16, 16, 8, 16, 14)
_GREEN = (0, 14, 15, 15, 15, 16, 15, 16, 16, 16, 16, 16, 16, 16, 15)
_DUSK = (0, 2, 3, 4, 5, 9, 14, 8, 19, 17, 10, 11, 12, 10, 8)
_GOLD = (0, 9, 17, 17, 17, 18, 19, 19, 18, 17, 18, 18, 12, 18, 19)
_MIST = (0, 17, 17, 17, 18, 18, 19, 19, 18, 18, 18, 18, 18, 18, 19)


def _depth_key(x):
    keys = ((1520, _GREEN), (1570, _FERN), (1660, _CLEAR),
            (1830, _CLEAR), (2180, _DUSK), (2390, _GOLD), (2438, _MIST))
    for (a, old), (b, new) in zip(keys, keys[1:]):
        if x <= b:
            progress = (x-a)/(b-a)
            # Stagger the warm accents and dark folds across the crossing.
            return [n if progress > (.15+.7*((i*5)%13)/12) else o
                    for i,(o,n) in enumerate(zip(old,new))]


def _frame(seconds):
    people = [person for i in range(2) if (person := _walk(seconds, i))]
    if not people:
        return np.empty((0, 4), dtype=np.int32)
    x0 = int(min(p[0] for p in people))-150
    x1 = int(max(p[0] for p in people))+120
    y0 = 785
    image = Image.new('L',(x1-x0,795))
    for person in people:
        x = person[0]
        actors = Image.new('L', image.size)
        wet = Image.new('L', image.size)
        lights, contacts = [], []
        _figure(ImageDraw.Draw(actors), person, x0, y0, lights, contacts)
        _shine(ImageDraw.Draw(wet), lights, contacts, x0, y0, seconds)
        wet.paste(actors, mask=actors.point(lambda v: 255 if v else 0))
        box = wet.getbbox()
        patch = wet.crop(box)
        # Feather just the dark outer contour with the local half tone.
        ink=np.asarray(patch)
        padded=np.pad(ink!=0,1)
        inside=(padded[1:-1,:-2]&padded[1:-1,2:]&padded[:-2,1:-1]&padded[2:,1:-1])
        edge=9 if x>1950 else 14 if person[4] else 3
        patch=Image.fromarray(np.where((ink==1)&~inside,edge,ink).astype('u1'))
        patch = patch.point(_depth_key(x)+[0]*(256-len(_CLEAR)))
        opacity = min(1, (x-1520)/52, (2438-x)/19)
        if opacity < 1:
            # Fine fixed grain lets actual foliage show through the final
            # mist without cutting a straight line across either walker.
            yy, xx = np.ogrid[:patch.height,:patch.width]
            xx = xx + box[0]+x0
            yy = yy + box[1]+y0
            grain = ((xx*73+yy*151+xx*yy*17) % 257)/257
            patch = Image.fromarray(np.where(grain < opacity,np.asarray(patch),0).astype('u1'))
        image.paste(patch,box,mask=patch.point(lambda v: 255 if v else 0))
    stencil = np.asarray(image)
    boundary = np.pad(stencil, ((0,0),(1,1)))
    row, col = np.where(boundary[:,1:] != boundary[:,:-1])
    starts = boundary[row,col+1] != 0
    finishes = boundary[row,col] != 0
    return np.column_stack((boundary[row[starts],col[starts]+1], row[starts]+y0,
                            col[starts]+x0,col[finishes]+x0)).astype(np.int32)


def _compact(frame):
    """Bridge only through later opaque inks on the same scanline."""
    if not len(frame):
        return [np.empty((0,3), np.int32) for _ in INKS]
    c, y, x, end = frame.T
    block = np.cumsum(np.r_[True, (y[1:] != y[:-1]) | (x[1:] != end[:-1])])
    tracks = []
    for ink in range(1, len(INKS)+1):
        ids = np.flatnonzero(c <= ink)
        hit = c[ids] == ink
        joins = hit[1:] & hit[:-1] & (block[ids[1:]] == block[ids[:-1]])
        start = ids[hit & ~np.r_[False, joins]]
        stop = ids[hit & ~np.r_[joins, False]]
        tracks.append(np.column_stack((y[start],x[start],end[stop])))
    return tracks


def layers():
    """Each ink has disjoint global y, left, right runs. Composite in order."""
    poses = [[] for _ in INKS]
    for i in range(POSES):
        for track, spans in zip(poses, _compact(_frame(i*60/POSES))):
            track.append(spans)
    for ink, track in zip(INKS, poses):
        yield ink, 3, track
