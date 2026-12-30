"""Portable QFP1/QFP2 reference evaluator. See ../media/QFP.md."""
from array import array
from bisect import bisect_left
from collections import OrderedDict
import struct
import sys

from lfb1 import require, uint

W, H, TURN = 1720, 720, 384
AREA = W * H
MASK = (1 << 32) - 1
# Two address/key planes plus either three words per run or two
# fixed/active planes, and one coordinate per axis.
PLAN_WORDS = 5*65536 + W + H
PLAN_COUNT = 4


def _expand(grid, width, height, cols, rows):
    """Replicate completed RGBA pixels with exact integer centre sampling."""
    if (width,height) == (cols,rows):
        return grid
    offsets = [(2*i+1)*width//(2*cols)*4 for i in range(cols)] if width != cols else None
    lines = []
    previous = -1
    for j in range(rows):
        source = (2*j+1)*height//(2*rows)
        if source != previous:
            start = source*width*4
            line = grid[start:start+width*4]
            if offsets is not None:
                line = b"".join(line[i:i+4] for i in offsets)
            previous = source
        lines.append(line)
    return b"".join(lines)


def integers(data, kind="I"):
    a = array(kind)
    a.frombytes(data)
    if sys.byteorder == "big":
        a.byteswap()
    return a


def signed(n):
    return n if n < 1 << 31 else n - (1 << 32)


def unpack(raw):
    require(8 <= len(raw) <= 35 << 20, "invalid indexed length")
    if raw[:4] == b"QFP1":
        require(len(raw) % 4 == 0 and len(raw) <= 32 << 20, "invalid QFP1 length")
        return integers(raw)
    count = int.from_bytes(raw[4:8], "little")
    require(raw[:4] == b"QFP2" and 1 <= count <= 2048, "invalid QFP2")
    out = array("I")
    pos = 8
    for _ in range(count):
        require(pos + 8 <= len(raw), "missing block")
        kind, n = struct.unpack_from("<II", raw, pos)
        pos += 8
        require(kind <= 6 and 0 < n <= (1 << 23) - len(out), "invalid block")
        length = {1: n+1024, 2: 2*n, 6: 8}.get(kind, 4*n)
        require(pos + length <= len(raw), "short block")
        b = memoryview(raw)[pos:pos+length]
        pos += length
        if kind == 0:
            out.extend(integers(b))
        elif kind == 1:
            palette = integers(b[:1024])
            out.extend(palette[i] for i in b[1024:])
        elif kind == 2:
            out.extend(iter(integers(b, "H")))
        elif kind in (3, 4):
            rows, extra = divmod(n, kind)
            require(not extra and rows <= 2048, "invalid columns")
            columns = integers(b)
            start = 0
            for row in range(rows):
                if kind == 3:
                    start = (start + columns[row]) & MASK
                    columns[row] = start
                out.extend(columns[row::rows])
        elif kind == 5:
            total = 0
            for i, (delta,) in enumerate(struct.iter_unpack("<I", b)):
                total += delta
                require((not i or delta) and total <= MASK, "invalid gap")
                out.append(total)
        else:
            offset, rotation = struct.unpack("<II", b)
            end = offset+n
            require(n > TURN and end <= len(out) and rotation < TURN, "invalid reference")
            pivot = end-TURN+rotation
            out.extend(out[offset:end-TURN])
            out.extend(out[pivot:end])
            out.extend(out[end-TURN:pivot])
    require(pos == len(raw), "trailing QFP2 data")
    return out


def blend(top, bottom, alpha):
    result = 0xff000000
    for shift in (0, 8, 16):
        a, b = (top >> shift) & 255, (bottom >> shift) & 255
        result |= ((alpha*a + (255-alpha)*b + 127)//255) << shift
    return result


class Indexed:
    width, height, clocks = W, H, ()

    def __init__(self, raw):
        words = unpack(raw)
        data = memoryview(words).toreadonly()
        pos = 0

        def take(n):
            nonlocal pos
            require(pos+n <= len(data), "truncated QFP1")
            pos += n
            return data[pos-n:pos]

        def tag(name):
            if pos < len(data) and data[pos] == int.from_bytes(name, "little"):
                take(1)
                return True
            return False

        require(tag(b"QFP1"), "invalid expanded magic")
        w, h, ticks, tracks, sprites = take(5)
        require((w,h,ticks) == (W,H,TURN) and tracks <= 64 and sprites <= 128, "bad header")
        self.base = take(AREA)
        self._projection = None
        self._plans = OrderedDict()
        self._plan_words = 0
        self.tracks = []
        writes = 2*AREA
        for _ in range(tracks):
            n, size, banks = take(3)
            require(0 < n <= AREA and 0 < size <= 4096 and not size%16 and 0 < banks <= 24,
                    "invalid track")
            pixels, keys, colors, poses = take(n), take(n), take(size*banks), take(TURN)
            require(pixels[-1] < AREA and all(a < b for a,b in zip(pixels,pixels[1:]))
                    and max(keys) < size and max(poses) < banks*16, "invalid palette address")
            writes += n
            self.tracks.append((pixels, keys, colors, poses, size))
        self.sprites = []
        for _ in range(sprites):
            w, h = take(2)
            require(0 < w <= W and 0 < h <= H, "invalid sprite")
            self.sprites.append((w,h,take(w*h)))
        self.commands = []
        peak = 0
        for _ in range(TURN):
            n, = take(1)
            require(n <= 2048, "excess commands")
            commands = take(4*n)
            cost = 0
            for i, opacity in zip(commands[::4],commands[3::4]):
                require(i < sprites and opacity <= 255, "invalid command")
                cost += len(self.sprites[i][2])
            peak = max(peak,cost)
            self.commands.append(commands)
        periods = [TURN]*tracks
        if tag(b"CLKS"):
            periods = take(tracks)
            require(tracks and all(periods), "invalid periods")
        self.tint = [0]*tracks
        if tag(b"TINT"):
            self.tint = take(tracks)
            require(tracks and max(self.tint) <= 1, "invalid tint")
        self.hz = 12
        self.rates = [(m,1,0,TURN) for m in periods]
        groups = 0
        self.runs = ()
        if tag(b"LF01"):
            self.hz, = take(1)
            require(tracks and not sprites and 1 <= self.hz <= 1000, "invalid rate")
            self.rates = []
            for _ in range(tracks):
                m,s,o,k = take(4)
                require(s < m and o < m and 1 <= k <= TURN, "invalid clock")
                self.rates.append((m,s,o,k))
        elif tag(b"LIFT"):
            groups,n = take(2)
            require(0 < groups <= 4096 and n <= AREA, "invalid displacement")
            self.curves = take(groups*TURN)
            bounds = []
            for g in range(groups):
                shifts = list(map(signed,self.curves[g*TURN:(g+1)*TURN]))
                dx = [(d+860)%W-860 for d in shifts]
                bounds.append((min(0,min(shifts)),max(0,max(shifts)),min(0,min(dx)),max(0,max(dx))))
            self.runs = take(3*n)
            total = 0
            for a,length,g in zip(self.runs[::3],self.runs[1::3],self.runs[2::3]):
                require(g < groups and length, "invalid run")
                lo,hi,left,right = bounds[g]
                total += length
                require(total <= AREA and a+lo >= 0 and a+length+hi <= AREA and
                        a%W+left >= 0 and a%W+length+right <= W, "run outside plate")
            writes += total
        require(pos == len(data) and writes+peak <= 66000000, "trailing data or excess work")

        self.work = dict(maxSpans=len(self.runs)//3, maxSourceWrites=writes+peak,
                         maxWakeEdges=(tracks+groups+1)*TURN, maxWakeSpans=(tracks+TURN)*30+len(self.runs)//3)

    def _address(self, pixel):
        # The last track wins, even for tint, which reads the original plate.
        for i in range(len(self.tracks)-1, -1, -1):
            pixels, keys = self.tracks[i][:2]
            if pixels[0] <= pixel <= pixels[-1]:
                j = bisect_left(pixels, pixel)
                if j < len(pixels) and pixels[j] == pixel:
                    return ((i+1) << 12) | keys[j]
        return 0

    def _project(self, sample, camera):
        x,y,w,h,cols,rows = camera
        if camera in self._plans:
            plan, _ = self._plans[camera]
            self._plans.move_to_end(camera)
        else:
            xs = array("I", (x+(2*i+1)*w//(2*cols) for i in range(cols)))
            ys = array("I", (y+(2*i+1)*h//(2*rows) for i in range(rows)))
            pixels = array("I", (py*W+px for py in ys for px in xs))
            # For sparse animation it is cheaper to visit the painted
            # positions and locate them on the grid than the reverse.
            if sum(len(t[0]) for t in self.tracks) < len(pixels):
                keys = array("I", [0])*len(pixels)
                for i,(addresses,inks,*_) in enumerate(self.tracks):
                    for address,key in zip(addresses,inks):
                        j = bisect_left(pixels,address)
                        if j < len(pixels) and pixels[j] == address:
                            keys[j] = ((i+1)<<12) | key
            else:
                keys = array("I", map(self._address, pixels))
            spans = array("I")
            for a,length,g in zip(self.runs[::3],self.runs[1::3],self.runs[2::3]):
                begin = bisect_left(pixels, a)
                end = bisect_left(pixels, a+length, begin)
                if begin < end:
                    spans.extend((begin,end,g))
            fixed = active = None
            if not spans:
                fixed = array("I", (self.base[p] for p in pixels))
                active = array("I", (j for j,k in enumerate(keys) if k))
            plan = camera,pixels,keys,spans,xs,ys,fixed,active
            words = sum(len(part) for part in plan[1:] if part is not None)
            while len(self._plans) >= PLAN_COUNT or self._plan_words + words > PLAN_WORDS:
                _, (_, old_words) = self._plans.popitem(last=False)
                self._plan_words -= old_words
            self._plans[camera] = plan, words
            self._plan_words += words
        self._projection = plan
        _,pixels,keys,spans,xs,ys,fixed,active = plan
        tick = sample % TURN
        # Apply shifts in authored order. Every nonzero shift reads the
        # immutable source address, never the result of an earlier shift.
        source = pixels
        if spans:
            source = pixels[:]
            for i in range(0,len(spans),3):
                d = signed(self.curves[spans[i+2]*TURN+tick])
                if d:
                    for j in range(spans[i],spans[i+1]):
                        source[j] = pixels[j]+d
        banks = []
        for (_,_,colors,poses,stride),(m,s,o,k),tint in zip(self.tracks,self.rates,self.tint):
            slot = ((sample*s+o)%m)*k//m
            bank,rotation = divmod(poses[slot*TURN//k],16)
            banks.append((colors,bank*stride,rotation,tint))
        frame = fixed[:] if fixed is not None else array("I", [0])*len(source)
        for j in active if active is not None else range(len(source)):
            pixel = source[j]
            code = keys[j] if source is pixels or pixels[j] == pixel else self._address(pixel)
            if code:
                colors,start,rotation,tint = banks[(code>>12)-1]
                ink = colors[start+(code&4080)+((code+rotation)&15)]
                if tint:
                    ink = blend(ink,self.base[pixel],ink>>24)
            else:
                ink = self.base[pixel]
            frame[j] = ink
        commands = self.commands[tick]
        for i in range(0,len(commands),4):
            sprite,sx,sy,opacity = commands[i:i+4]
            sw,sh,inks = self.sprites[sprite]
            sx,sy = signed(sx),signed(sy)
            left,right = bisect_left(xs,sx),bisect_left(xs,sx+sw)
            for row in range(bisect_left(ys,sy),bisect_left(ys,sy+sh)):
                for col in range(left,right):
                    ink = inks[(ys[row]-sy)*sw+xs[col]-sx]
                    alpha = ((ink>>24)*opacity+127)//255
                    if alpha:
                        j = row*cols+col
                        frame[j] = blend(ink,frame[j],alpha)
        if sys.byteorder == "big":
            frame.byteswap()
        return frame.tobytes()

    def draw(self, sample=0, *, crop=(0,0,W,H), size=None):
        x,y,w,h = crop
        cols,rows = (w,h) if size is None else size
        require(uint(sample,64) and all(uint(v,32) for v in (x,y,w,h,cols,rows))
                and w and h and x+w <= W and y+h <= H and 1 <= cols <= 3440
                and 1 <= rows <= 1440, "invalid view")
        # Downsampling keeps the source addresses unique and row ordered.
        # Bound both the camera plan and projected displacement directory.
        gw,gh = min(w,cols),min(h,rows)
        if gw*gh <= 65536 and len(self.runs) <= 3*65536:
            grid = self._project(sample,(x,y,w,h,gw,gh))
            return _expand(grid,gw,gh,cols,rows)
        return self._full(sample,crop,(cols,rows))

    def _full(self, sample, crop, size):
        x,y,w,h = crop
        cols,rows = size
        tick = sample%TURN
        source = array("I")
        source.frombytes(self.base.cast("B"))
        for track,rate,tint in zip(self.tracks,self.rates,self.tint):
            pixels,keys,colors,poses,stride = track
            m,s,o,k = rate
            slot = ((sample*s+o)%m)*k//m
            bank,rotation = divmod(poses[slot*TURN//k],16)
            start = bank*stride
            for pixel,key in zip(pixels,keys):
                ink = colors[start+(key//16)*16+(key+rotation)%16]
                source[pixel] = blend(ink,self.base[pixel],ink>>24) if tint else ink
        frame = source[:]
        for a,length,g in zip(self.runs[::3],self.runs[1::3],self.runs[2::3]):
            d = signed(self.curves[g*TURN+tick])
            if d:
                frame[a:a+length] = source[a+d:a+d+length]
        c = self.commands[tick]
        for i,sx,sy,opacity in zip(c[::4],c[1::4],c[2::4],c[3::4]):
            sw,sh,inks = self.sprites[i]
            sx,sy = signed(sx),signed(sy)
            for py in range(max(y,sy),min(y+h,sy+sh)):
                for px in range(max(x,sx),min(x+w,sx+sw)):
                    ink = inks[(py-sy)*sw+px-sx]
                    alpha = ((ink>>24)*opacity+127)//255
                    if alpha:
                        j = py*W+px
                        frame[j] = blend(ink,frame[j],alpha)
        if crop != (0,0,W,H) or (cols,rows) != (W,H):
            xs = [x+(2*i+1)*w//(2*cols) for i in range(cols)]
            output = array("I")
            for j in range(rows):
                start = W*(y+(2*j+1)*h//(2*rows))
                output.extend(frame[start+i] for i in xs)
            frame = output
        if sys.byteorder == "big":
            frame.byteswap()
        return frame.tobytes()
