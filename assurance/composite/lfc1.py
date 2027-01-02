"""Reference writer, reader and evaluator for LFC1. See CONTRACT.md.

It shares no code with the players. Written to be read, not to be fast.
"""
import struct

MAGIC = 0x3143464C
WORDS = 8_388_608


def require(ok, message):
    if not ok:
        raise ValueError(message)


def paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    return a if pa <= pb and pa <= pc else b if pb <= pc else c


def filtered(data, width, sign):
    """Paeth differences of RGB rows (sign -1), or their inverse (sign 1)."""
    out, row = bytearray(len(data)), 3 * width
    known = out if sign > 0 else data
    for i in range(len(data)):
        left, up = i % row >= 3, i >= row
        guess = paeth(known[i - 3] if left else 0, known[i - row] if up else 0,
                      known[i - row - 3] if left and up else 0)
        out[i] = (data[i] + sign * guess) & 255
    return bytes(out)


def encode(width, height, hz, clocks, layers, ground):
    """layers: (ink, clock or None, [spans of each pose]), spans: (start, end) cells."""
    require(len(ground) == 3 * width * height, "ground size")
    words = [MAGIC, width, height, hz, len(clocks), len(layers), 0, 0]
    for clock in clocks:
        words += clock
    for ink, clock, poses in layers:
        shapes = list(dict.fromkeys(tuple(p) for p in poses))
        words += [ink, 64 if clock is None else clock, len(poses), len(shapes)]
        words += [shapes.index(tuple(p)) for p in poses]
        at = len(words) + len(shapes) + 1
        words.append(at)
        for shape in shapes:
            at += 2 * len(shape)
            words.append(at)
        for shape in shapes:
            last = 0
            for start, end in shape:
                words += [start - last, end - start]
                last = end
    words[7] = len(words)
    body = filtered(ground, width, -1)
    return struct.pack(f"<{len(words)}I", *words) + body + bytes(-len(body) % 4)


class Painting:
    def __init__(self, raw):
        require(len(raw) % 4 == 0 and 32 <= len(raw) <= 4 * WORDS, "length")
        w = struct.unpack(f"<{len(raw) // 4}I", raw)
        magic, self.width, self.height, self.hz, clocks, layers, zero, ground = w[:8]
        area = self.width * self.height
        require(magic == MAGIC and zero == 0, "header")
        require(0 < self.width <= 1 << 20 and 0 < self.height <= 1 << 20, "canvas")
        require(1 <= self.hz <= 1000 and clocks <= 64 and 1 <= layers <= 256, "counts")
        require(ground + area <= WORDS and ground + (3 * area + 3) // 4 == len(w), "background")
        at = 8 + 3 * clocks
        require(at <= ground, "clocks")
        self.clocks = [w[i:i + 3] for i in range(8, at, 3)]
        require(all(step < d and offset < d for d, step, offset in self.clocks), "clock")
        self.layers = []
        for _ in range(layers):
            require(at + 7 <= ground, "layer")
            ink, clock, poses, shapes = w[at:at + 4]
            require(ink >> 24 == 255 and 1 <= poses <= 4096 and 1 <= shapes <= poses, "layer")
            require(clock < clocks or (clock == 64 and poses == 1), "layer clock")
            base = at + 4 + poses
            at = base + shapes + 1
            require(at <= ground, "layer directory")
            held, ends = w[base - poses:base], w[base:at]
            require(max(held) < shapes and ends[0] == at, "shape numbers")
            found = []
            for end in ends[1:]:
                require(at <= end <= ground and (end - at) % 2 == 0, "shape")
                spans, last = [], 0
                for i in range(at, end, 2):
                    start = last + w[i]
                    last = start + w[i + 1]
                    require(w[i + 1] and last <= area and start % self.width + w[i + 1] <= self.width, "span")
                    spans.append((start, last))
                found.append(spans)
                at = end
            self.layers.append((ink, clock, held, found))
        require(at == ground, "end of layers")
        body = raw[4 * ground:]
        require(not any(body[3 * area:]), "padding")
        self.ground = filtered(body[:3 * area], self.width, 1)

    def phases(self, t):
        return [((t % d * step + offset) % d, d) for d, step, offset in self.clocks]

    def frame(self, phases, hidden=()):
        """The whole canvas as a list of 0xAABBGGRR."""
        g = self.ground
        out = [0xFF000000 | g[i + 2] << 16 | g[i + 1] << 8 | g[i] for i in range(0, len(g), 3)]
        for ink, clock, held, shapes in self.layers:
            if clock in hidden:
                continue
            n, d = phases[clock] if clock < 64 else (0, 1)
            for a, b in shapes[held[n * len(held) // d]]:
                out[a:b] = [ink] * (b - a)
        return out

    def draw(self, t=0, phases=None, crop=None, size=None, hidden=()):
        whole = self.frame(phases or self.phases(t), hidden)
        x, y, w, h = crop or (0, 0, self.width, self.height)
        cols, rows = size or (w, h)
        cells = [whole[(y + (2 * j + 1) * h // (2 * rows)) * self.width + x + (2 * i + 1) * w // (2 * cols)]
                 for j in range(rows) for i in range(cols)]
        return struct.pack(f"<{len(cells)}I", *cells)
