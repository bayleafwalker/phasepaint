"""Standalone PN01 reference renderer. See ../panorama/README.md."""
from bisect import bisect_left
import json
from math import ceil, sqrt
import re
import struct

from lfb1 import require, uint

MAX = 4_000_000


def number(v, lo=-MAX, hi=MAX):
    require(type(v) is int and lo <= v <= hi, "invalid PN01 integer")


def sequence(v, lo, hi=None):
    require(type(v) is list and lo <= len(v) <= (lo if hi is None else hi),
            "invalid PN01 list")
    return v


def triangle(t, period):
    return period - abs(2*(t % period) - period)


def mix(a, b, weight):
    return bytes((x*(255-weight) + y*weight + 127)//255 for x, y in zip(a, b))


def spans(kind, points, y):
    if kind == 2:
        crossings = []
        ax, ay = points[-2:]
        for bx, by in zip(points[::2], points[1::2]):
            if min(ay, by) <= y < max(ay, by):
                crossings.append(ax - (ax-bx)*(y-ay)//(by-ay))
            ax, ay = bx, by
        crossings.sort()
        return zip(crossings[::2], crossings[1::2])
    left, top, right, bottom = points
    if kind == 1:
        v = (2*y+1-top-bottom)/(bottom-top)
        radius = (right-left)*sqrt(1-v*v)/2
        center = (left+right-1)/2
        return [(ceil(center-radius), ceil(center+radius))]
    return [(left, right)]


class Panorama:
    def __init__(self, raw):
        self.coverage = None
        if raw[:4] == b"PV01":
            require(20 <= len(raw) <= (3 << 20)+20, "bad PV01 size")
            self.coverage = struct.unpack_from("<4I", raw, 4)
            raw = raw[20:]
        require(raw[:4] == b"PN01" and len(raw) <= 3 << 20, "bad panorama")
        try:
            scene = json.loads(raw[4:].decode("utf8"))
        except RecursionError as exc:
            raise ValueError("nested panorama") from exc
        (title, w, h, hz, clocks, paints, before, mirror, after) = sequence(scene, 9)
        require(type(title) is str and len(title.encode("utf-16-le")) <= 320
                and not re.search(r"[\x00-\x1f\x7f]", title), "invalid panorama title")
        number(w, 1)
        number(h, 1)
        number(hz, 1, 240)
        if self.coverage:
            x, y, cw, ch = self.coverage
            require(cw and ch and x+cw <= w and y+ch <= h, "bad PV01 coverage")
        self.title, self.width, self.height, self.hz = title, w, h, hz
        periods = {}
        for clock in sequence(clocks, 0, 32):
            name, period = sequence(clock, 2)
            require(type(name) is str and re.fullmatch("[a-z][a-z0-9-]{0,47}", name)
                    and name not in periods, "bad panorama clock")
            number(period, 1, 10_000_000)
            periods[name] = period
        self.clocks, self.periods = tuple(periods), tuple(periods.values())
        self.paints = []
        for paint in sequence(paints, 1, 2048):
            a, b, top, bottom, opacity, clock, offset = sequence(paint, 7)
            number(a, 0, 0xffffff)
            number(b, 0, 0xffffff)
            number(top)
            number(bottom, top)
            number(opacity, 1, 255)
            number(clock, -1, len(clocks)-1)
            number(offset, 0, 10_000_000)
            self.paints.append((a.to_bytes(3, 'big'), b.to_bytes(3, 'big'), top,
                                bottom, opacity, clock, offset))
        self.mirror = mirror
        if mirror is not None:
            line, clock, amplitude, pitch = sequence(mirror, 4)
            number(line, 1, h-1)
            number(clock, 0, len(clocks)-1)
            number(amplitude, 0, w)
            number(pitch, 1, h)
        self.before = sequence(before, 0, 2048)
        self.after = sequence(after, 0, 2048)
        number(len(before)+len(after), 0, 2048)
        shapes = coords = 0
        for group in before + after:
            clock, offset, path, items = sequence(group, 4)
            number(clock, -1, len(clocks)-1)
            number(offset, 0, 10_000_000)
            require(len(sequence(path, 2, 128)) % 2 == 0, "odd path")
            for c in path:
                number(c)
            for shape in sequence(items, 1, 20000):
                paint, kind, *points = sequence(shape, 6, 130)
                number(paint, 0, len(paints)-1)
                number(kind, 0, 2)
                for c in points:
                    number(c)
                if kind == 2:
                    require(len(points) >= 6 and len(points) % 2 == 0, "bad polygon")
                else:
                    require(len(points) == 4 and points[0] < points[2]
                            and points[1] < points[3], "bad bounds")
                shapes += 1
                coords += len(points)
                require(shapes <= 20000 and coords <= 300000, "excess geometry")

    def check_coverage(self, crop):
        if self.coverage:
            x, y, w, h = crop
            a, b, cw, ch = self.coverage
            require(a <= x and b <= y and x+w <= a+cw and y+h <= b+ch, "outside PV01 coverage")

    def draw(self, sample, crop, size, holds):
        self.check_coverage(crop)
        x, y, w, h = crop
        cols, rows = size
        require(uint(sample, 64) and all(uint(i, 32) for i in (*crop, *size))
                and w and h and x+w <= self.width and y+h <= self.height
                and 0 < cols <= 3440 and 0 < rows <= 1440, "invalid view")
        require(holds.keys() <= set(self.clocks), "unknown hold")
        ticks = []
        for name, period in zip(self.clocks, self.periods):
            if name in holds:
                n, d = holds[name]
                require(uint(n, 32) and uint(d, 32) and n < d, "bad hold")
                ticks.append(n*period//d)
            else:
                ticks.append(sample % period)
        xs = [x+(2*i+1)*w//(2*cols) for i in range(cols)]
        ys = [y+(2*i+1)*h//(2*rows) for i in range(rows)]
        direct = (ys, [0]*rows, False, 0)
        passes = [(self.before, direct)]
        if self.mirror:
            line, clock, amp, pitch = self.mirror
            period = self.periods[clock]
            reflected, shifts = [], []
            for gy in reversed(ys):
                if gy < line:
                    break
                reflected.append(2*line-1-gy)
                k = (gy-line)//pitch
                a, b = [triangle(ticks[clock]+((k*m) & 0xffffffff), period)
                        for m in (31237, 571)]
                shifts.append(amp*(4*a+2*b-3*period)//(2*period))
            passes.append((self.before, (reflected, shifts, True, 2*amp)))
        passes.append((self.after, direct))
        writes, edges = cols*rows, 0
        plan = []
        for groups, projection in passes:
            lines, _, _, reach = projection
            for clock, offset, path, items in groups:
                count = len(path)//2
                period = self.periods[clock] if clock >= 0 else 1
                t = (ticks[clock]+offset) % period if clock >= 0 else 0
                i, frac = divmod(t*count, period)
                dx, dy = [(path[2*i+c]*(period-frac) + path[2*((i+1)%count)+c]*frac)//period
                          for c in (0, 1)]
                for paint, kind, *points in items:
                    left, right = min(points[::2])+dx, max(points[::2])+dx
                    if right <= x-reach or left >= x+w+reach:
                        continue
                    first = bisect_left(lines, min(points[1::2])+dy)
                    end = bisect_left(lines, max(points[1::2])+dy)
                    if first == end:
                        continue
                    writes += (end-first)*min(cols, ((right-left)*cols+w-1)//w)
                    edges += (end-first)*(len(points)//2 if kind == 2 else 1)
                    require(writes <= 320000000 and edges <= 12000000, "excess PN01 work")
                    plan.append((projection, first, end, dx, dy, paint, kind, points))
        frame = bytearray(b"\x00\x00\x00\xff")*(cols*rows)
        for (lines, shifts, reverse, _), first, end, dx, dy, paint, kind, points in plan:
            a, b, top, bottom, alpha, clock, offset = self.paints[paint]
            weight = 0
            if clock >= 0:
                period = self.periods[clock]
                weight = 255*triangle(ticks[clock]+offset, period)//period
            for j in range(first, end):
                local_y = lines[j]-dy
                row = (rows-1-j if reverse else j)*cols
                if clock < 0 and top != bottom:
                    weight = max(0, min(255, 255*(local_y-top)//(bottom-top)))
                ink = mix(a,b,weight)
                for lo, hi in spans(kind, points, local_y):
                    start = row + bisect_left(xs, lo+dx-shifts[j])
                    stop = row + bisect_left(xs, hi+dx-shifts[j])
                    if alpha == 255:
                        frame[4*start:4*stop] = (ink+b"\xff")*(stop-start)
                    else:
                        for k in range(4*start, 4*stop, 4):
                            frame[k:k+3] = mix(frame[k:k+3], ink, alpha)
        return bytes(frame)
