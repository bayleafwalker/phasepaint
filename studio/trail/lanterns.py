"""The lamplighters. One minute from the fern bank to the bend, in world pixels."""
from math import cos, sin, tau, exp, floor
import numpy as np
from PIL import Image, ImageDraw


# All visible runs come from one opaque stencil. This keeps fine highlights
# and occluding coats intact where the walkers and their reflections meet.
INKS = ('10202a', '22323b', '462d38', '813939', 'b65942', '1d4147',
        '326362', '70907c', 'a37751', 'd8924f', 'ffc168', 'fff3b1')
POSES = 360


def _walk(seconds, companion):
    t = (seconds + 11 - 2.85 * companion) % 60
    if t >= 50:
        return None
    # Perspective, with the path turning first toward the centre and then
    # sharply away at the sunlit bank. Footfalls have different cadences.
    depth = 1 / (1 + t / 16)
    y = 832 + 328 * depth ** 1.36
    x = (1390 + 1080 * (1 - exp(-t / 14)) - 19 * exp(-((t - 17) / 5.3) ** 2)
         + (8 - 19 * companion) * depth)
    height = (y - 819) * (.59 - .057 * companion)
    if x < 1450 or x > 2440:
        return None
    phase = tau * (t * (.623 + .041 * companion) + .053 * sin(t * .41))
    return x, y, height, phase, companion


def _figure(draw, person, x0, y0, lights):
    x, y, height, phase, second = person
    s = height / 100
    step, sway = sin(phase), cos(phase)
    bob = 1.7 * abs(step)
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
    oval(2, 0, 100, 13, 1.5)
    for sign in (-1, 1):
        angle = phase + (tau/2 if sign < 0 else 0)
        lift = max(0, -cos(angle))
        ankle = sign*5 - 8*sin(angle)
        level = 99 - 7*lift + sin(angle)*1.6
        knee = sign*4 + 3*lift - 2*sin(angle)
        line(1, 6, sign*5, 62, knee, 81, ankle, level)
        line(2, 2, knee-1, 81, ankle-1, level-2)
        line(1, 3.2, ankle-2, level, ankle+5, level-lift*2)
        line(9, .8, ankle+2, level-1-lift, ankle+4, level-1-lift)
    # Backlit travelling cloak, hood lifted slightly as the leg extends.
    y += bob*s
    lean = 1.2*sway
    hem = 2.5*step + (3 if second else 0)
    shape(1, -8, 19, -16, 25, -19, 51, -22+hem, 71, -15, 73,
          -7, 72, -4, 75, 12, 72, 17, 69, 13, 35, 10, 22)
    shape(coat, -8, 20, -14, 26, -16, 49, -19+hem, 69, -11, 72,
          -5, 70, 2, 73, 15, 68, 11, 34, 8, 22)
    shape(fold, -6, 22, -13, 28, -11, 38, -16+hem, 67, -11, 66, -4, 37,
          0, 29, 2, 47, 6, 68, 12, 66, 9, 30)
    shape(3 if not second else 2, -3, 29, -7, 60, -8, 71, -3, 68, 0, 45)
    line(edge, 1.15, 9, 25, 12, 32, 13, 44)
    line(edge, .8, 8, 69, 15, 67, 14, 64)
    # Satchel and brass toggle.
    line(1, 2.6, 9, 21, -11, 49)
    line(9, 1, 9, 22, -10, 47)
    shape(1, -15, 43, -4, 45, -5, 56, -17, 55)
    shape(3, -15, 44, -5, 46, -6, 54, -15, 53)
    line(9, 1.2, -15, 46, -12, 50, -6, 48)
    oval(11, -11, 50, .65, .9)
    # Cowl and rain collar. The peak points toward the far bend.
    y -= .5*bob*s
    x += lean*s
    shape(1, -11, 23, -8, 17, -8, 8, -4, 2, 2, 0, 8, 3, 11, 10,
          9, 16, 8, 19, 13, 25, -3, 30, -14, 26)
    shape(coat, -10, 23, -6, 15, -7, 9, -3, 3, 3, 1, 9, 6, 9, 12,
          5, 19, 10, 23, -1, 27)
    shape(fold, -5, 9, -2, 3, 4, 3, 8, 8, 4, 6, -1, 13, 1, 18)
    line(edge, 1, -4, 4, 1, 1, 6, 3, 9, 7)
    line(9, .9, 9, 11, 7, 16)
    line(fold, 1.4, -11, 23, -2, 26, 10, 21)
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
    oval(12, a+.55, b+1+sin(phase*2)*.49, 2.2, 3.5)
    line(11, 1, a-4, b-5, a+3, b-5)
    lights.append((x+a*s, y+(b-100)*s, s, phase))


def _shine(draw, lights, x0, y0, t):
    turn = t*tau/60
    for x, y, s, phase in lights:
        # Wet gravel below the lamp retains a broken, foreshortened streak.
        reach = min(365, 185*s+64)
        for k in range(54):
            u = k/54
            gy = y+51*s+reach*u
            if gy < 1000:
                continue
            drift = sin(gy*.19+turn*7+phase*.06)*4 + sin(gy*.029+turn*2)*5
            cx = x + (x-2200)*u*.10 + drift
            half = (1-u)*s*(4.2 + 5.3*(.5+.5*cos(gy*.31)))
            level = (1-u)**1.4 * min(1, s*.94)
            if level < .09:
                continue
            j = round(gy-y0)
            for dx, frac, shade in ((-1.4,.74,9),(.9,.64,9),(0,1.05,10),(.1,.55,11)):
                intensity = level*(.8+.2*sin(turn*13+k*.69+dx*4))
                if intensity < (shade-8)*.111:
                    continue
                gx = round(cx-x0+dx*half)
                r = round(half*frac)
                draw.line((gx-r,j,gx+r,j),fill=shade,width=2 if k%4==0 else 1)


def _frame(seconds):
    people = [person for i in range(2) if (person := _walk(seconds, i))]
    if not people:
        return np.empty((0, 4), dtype=np.int32)
    x0 = int(min(p[0] for p in people))-150
    x1 = int(max(p[0] for p in people))+120
    y0 = 785
    image = Image.new('L',(x1-x0,795))
    actors = Image.new('L', image.size)
    lights = []
    for person in people:
        _figure(ImageDraw.Draw(actors), person, x0, y0, lights)
    _shine(ImageDraw.Draw(image), lights, x0, y0, seconds)
    image.paste(actors, mask=actors.point(lambda v: 255 if v else 0))
    stencil = np.asarray(image).copy()
    # Ragged edges of the two fern banks in front of the path.
    if x0 < 1700 or x1 > 2290:
        y = np.arange(stencil.shape[0])[:, None] + y0
        x = np.arange(stencil.shape[1])[None, :] + x0
        fringe = 3.2*np.sin(y*.32) + 2.8*np.sin(y*.109) + (y%7)*.55
        left = 1620 + np.clip(y-1000,-100,75)*.27 + fringe
        right = 2378 - np.clip(y-875,-28,86)*.79 - fringe*.56
        stencil[(x < left) | (x > right)] = 0
    boundary = np.pad(stencil, ((0,0),(1,1)))
    row, col = np.where(boundary[:,1:] != boundary[:,:-1])
    starts = boundary[row,col+1] != 0
    finishes = boundary[row,col] != 0
    return np.column_stack((boundary[row[starts],col[starts]+1], row[starts]+y0,
                            col[starts]+x0,col[finishes]+x0)).astype(np.int32)


def layers():
    """Emit sorted, disjoint global y, left, right runs. Right ends are exclusive."""
    poses = [[] for _ in INKS]
    for i in range(POSES):
        frame = _frame(i*60/POSES)
        for ink, track in enumerate(poses,1):
            track.append(frame[frame[:,0]==ink,1:].copy())
    for ink, track in zip(INKS, poses):
        yield ink, 3, track
