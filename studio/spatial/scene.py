"""Finite orthographic stage. All coordinates are logical pixels."""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from studio.maps import paint

check = paint.check
WEATHER = ("still", "clear", "cloud", "rain", "snow")
SINE = (0, 500, 866, 1000, 866, 500, 0, -500, -866, -1000, -866, -500)


def integer(n, low, high):
    check(type(n) is int and low <= n <= high, f"expected integer {low}..{high}")
    return n


def shift(camera, gain):
    a, b = gain
    n = -camera * a
    return (1 if n >= 0 else -1) * ((2 * abs(n) + b) // (2 * b))


def validate_gain(g):
    check(isinstance(g, list) and len(g) == 2, "expected rational gain")
    integer(g[0], -256, 256)
    integer(g[1], 1, 256)
    check(abs(g[0]) <= 4 * g[1], "gain exceeds four")


def read_json(path, limit=65536):
    check(path.stat().st_size <= limit, f"oversized {path.name}")
    return json.loads(path.read_text())


def mask(path, size):
    with Image.open(path) as im:
        check(im.format == "PNG" and im.mode == "L" and im.size == size
              and im.n_frames == 1, f"expected aligned grayscale {path.name}")
        data = np.array(im)
    check(np.isin(data, [0, 255]).all(), f"expected binary {path.name}")
    return data != 0


def init(folder, lift=None, radius=8, rear=(0, 1)):
    """Add a stage alongside an existing map project. Never rewrite map files."""
    rgb, maps, config = paint.load(folder)
    integer(radius, 0, 32)
    validate_gain(list(rear))
    path = folder / "spatial.json"
    check(not path.exists() and not (folder / "backing.json").exists(), "stage exists")
    surfaces = []
    if lift:
        selected = mask(lift, tuple(config["size"]))
        check(selected.any() and not (selected & (maps["lock"] > 0)).any(),
              "lift needs unlocked paint")
        with (folder / "lift.png").open("xb") as out:
            Image.fromarray(selected.astype("uint8") * 255).save(out, "PNG")
        surfaces.append(dict(id="lift", kind="lift", gain=[1, 1], depth=210,
                             sway=[0, 1, 2, 3, 2, 1, 0, -1, -2, -3, -2, -1]))
    if "front" in maps:
        surfaces.append(dict(id="front", kind="front", gain=[1, 1], depth=225))
    spec = dict(version=1, base=config["base"], radius=radius, rear=list(rear),
                turnPeriod=48, surfaces=surfaces)
    with path.open("x") as out:
        json.dump(spec, out, indent=2)


def panels(atlas, turn):
    """Project the two front-facing edges of a square prism about its centre.

    Atlas columns run clockwise around four upright faces. Project shared
    vertices once and sample texel centres inside each half-open interval.
    """
    side = atlas.shape[1] // 4
    q, i = divmod(turn, 3)
    c, s = SINE[i + 3], SINE[i]
    edges = [-(c+s), c-s, c+s]
    # Units are 1/2000 pixel, with origin at front panel's left edge at rest.
    left, seam, right = [(e + 1000) * side for e in edges]
    start, stop = (left + 999) // 2000, (right + 999) // 2000
    x = np.arange(start, stop) * 2000 + 1000
    face = np.where(x < seam, q, (q + 1) % 4)
    u = np.where(x < seam, (x-left) * side // (seam-left),
                 (x-seam) * side // max(1, right-seam))
    columns = face * side + u
    return start, atlas[:, columns], columns


def overlap(shape, tile, x, y):
    """Slices into destination and source after signed clipping."""
    h, w = shape
    a, b = max(0, x), max(0, y)
    r, d = min(w, x + tile.shape[1]), min(h, y + tile.shape[0])
    if a >= r or b >= d:
        return None
    return np.s_[b:d, a:r], np.s_[b-y:d-y, a-x:r-x]


class Stage:
    def __init__(self, folder):
        self.folder = folder
        self.rgb, self.maps, self.config = paint.load(folder)
        self.h, self.w = self.shape = self.rgb.shape[:2]
        spec = self.spec = read_json(folder / "spatial.json")
        check(isinstance(spec, dict) and set(spec) ==
              {"version", "base", "radius", "rear", "turnPeriod", "surfaces"}
              and spec["version"] == 1 and spec["base"] == self.config["base"],
              "unknown or stale spatial project")
        self.radius = integer(spec["radius"], 0, 32)
        validate_gain(spec["rear"])
        self.pad = abs(shift(self.radius, spec["rear"]))
        self.periods = dict(self.config["periods"], turn=integer(spec["turnPeriod"], 12, 2**32-1))
        self.inks = {k: list(bytes.fromhex(v[1:])) for k, v in self.config["inks"].items()}
        self.threshold = np.random.default_rng(self.config["seed"]).integers(
            0, 255, self.shape, dtype=np.uint8)
        self.lock = self.maps["lock"] != 0
        self.cut = np.zeros(self.shape, bool)
        self.surfaces = []
        check(isinstance(spec["surfaces"], list) and len(spec["surfaces"]) <= 16,
              "expected up to 16 surfaces")
        for item in spec["surfaces"]:
            self.add(item)
        check(("front" in self.maps) == any(s["kind"] == "front" for s in self.surfaces),
              "map foreground must be included")
        check(not self.cut.all(), "lift needs some rear paint")
        self.source = np.pad(~self.cut, ((0, 0), (self.pad, self.pad)))
        self.back = np.pad(self.rgb, ((0, 0), (self.pad, self.pad), (0, 0)))
        self.provenance = self.source.astype(np.uint8)
        self.file = folder / "backing.json"
        if self.file.exists():
            data = read_json(self.file, 64 << 20)
            check(isinstance(data, dict) and set(data) == {"base", "pixels"}
                  and data["base"] == spec["base"] and isinstance(data["pixels"], list),
                  "invalid backing")
            for x, y, color, tag in data["pixels"]:
                x = integer(x, -self.pad, self.w+self.pad-1) + self.pad
                y = integer(y, 0, self.h-1)
                check(not self.provenance[y, x] and re.fullmatch("[0-9a-f]{6}", color)
                      and tag in ("fill", "brush"), "duplicate or invalid backing")
                self.back[y, x] = list(bytes.fromhex(color))
                self.provenance[y, x] = 2 if tag == "fill" else 3
        self.weather = None
        self.scan()

    def add(self, item):
        check(isinstance(item, dict) and {"id", "kind", "gain", "depth"} <= set(item)
              <= {"id", "kind", "gain", "depth", "sway", "x", "y", "mirror", "shadow"},
              "invalid surface")
        name, kind = item["id"], item["kind"]
        check(isinstance(name, str) and re.fullmatch("[a-z][a-z0-9-]{0,31}", name)
              and all(s["id"] != name for s in self.surfaces), "bad or duplicate surface id")
        validate_gain(item["gain"])
        z = integer(item["depth"], 0, 255)
        check(not self.surfaces or self.surfaces[-1]["depth"] < z, "order surfaces far to near")
        s = dict(item)
        if kind in ("lift", "front"):
            check(name == kind and "x" not in s and "y" not in s, "aligned surface required")
            if kind == "lift":
                self.cut = mask(self.folder / "lift.png", (self.w, self.h))
                check(self.cut.any() and not (self.cut & self.lock).any(), "invalid lift")
                tile = np.dstack((self.rgb, self.cut.astype(np.uint8)*255))
            else:
                check("front" in self.maps and "sway" not in s, "front uses map sway")
                tile = self.maps["front"]
                s["sway"] = self.config["sway"]
            s.update(x=0, y=0)
        else:
            check(kind in ("card", "prism"), "unknown surface")
            integer(s["x"], -1720, 1720)
            integer(s["y"], -720, 720)
            path = self.folder / (name + ".png")
            with Image.open(path) as im:
                check(im.width <= 1720 and im.height <= 720, "oversized texture")
                size = im.size
            tile = paint.foreground(path, size)
            if kind == "prism":
                check(size[0] % 4 == 0, "paint four equal panels")
        sway = s.setdefault("sway", [0]*12)
        check(isinstance(sway, list) and len(sway) == 12, "expected 12 sway positions")
        for dx in sway:
            integer(dx, -1720, 1720)
        if "mirror" in s:
            integer(s["mirror"], 1, self.h-1)
        if "shadow" in s:
            dx, dy = s["shadow"]
            integer(dx, -1720, 1720)
            integer(dy, -720, 720)
        solid = tile[:, :, 3] != 0
        cap = solid & ~np.roll(solid, 1, axis=0)
        cap[0] = solid[0]
        if kind == "front":
            cap = self.maps["cap"] > self.threshold
        s.update(tile=tile, cap=cap)
        self.surfaces.append(s)

    def geometry(self, camera, sway, turn):
        for s in self.surfaces:
            x = s["x"] + shift(camera, s["gain"]) + s["sway"][sway]
            tile, cap, columns = s["tile"], s["cap"], None
            if s["kind"] == "prism":
                dx, tile, columns = panels(tile, turn)
                x += dx
                cap = cap[:, columns]
            yield s, x, s["y"], tile, cap, columns

    def scan(self):
        # A zoom crop is a subset of 1×. Enumerate independent pose tuples,
        # deduplicating holds, and track only potentially missing addresses.
        self.required = np.zeros_like(self.source)
        self.views = {}
        sways = {tuple(s["sway"][i] for s in self.surfaces): i for i in range(12)}
        turns = range(12) if any(s["kind"] == "prism" for s in self.surfaces) else [0]
        self.states = (2*self.radius+1) * len(sways) * len(turns)
        for camera in range(-self.radius, self.radius+1):
            start = self.pad - shift(camera, self.spec["rear"])
            window = np.s_[:, start:start+self.w]
            possible = ~self.source[window]
            need = np.zeros(self.shape, bool)
            locked = np.pad(self.lock, ((0, 0), (self.pad, self.pad)))[window]
            if possible.any() or locked.any():
                for sway in sways.values():
                    for turn in turns:
                        visible = possible.copy()
                        for s, x, y, tile, _, _ in self.geometry(camera, sway, turn):
                            pair = overlap(self.shape, tile, x, y)
                            if pair:
                                dst, src = pair
                                solid = tile[src][:, :, 3] != 0
                                check(not (locked[dst] & solid).any(),
                                      f"{s['id']} crosses lock at camera {camera}, sway {sway}, turn {turn}")
                                visible[dst] &= ~solid
                        need |= visible
            self.required[window] |= need
            self.views[camera] = (start, np.packbits(need))

    def missing(self, camera=None):
        if camera is None:
            return self.required & (self.provenance == 0)
        start, packed = self.views[camera]
        missing = np.packbits(self.provenance[:, start:start+self.w] == 0)
        return int(np.unpackbits(packed & missing).sum())

    def fill(self):
        missing = self.missing()
        if missing.any():
            check(self.source.any(), "no rear paint to sample")
            nearest = ndimage.distance_transform_edt(~self.source, return_distances=False,
                                                    return_indices=True)
            self.back[missing] = self.back[tuple(nearest[:, missing])]
            self.provenance[missing] = 2

    def restore(self, plate):
        """Apply an aligned clean plate only to the hidden part of the cutout."""
        rgb = paint.source(plate)
        check(rgb.shape == self.rgb.shape, "rear plate size mismatch")
        centre = np.s_[:, self.pad:self.pad+self.w]
        active = self.required[centre] & (self.provenance[centre] != 3)
        self.back[centre][active] = rgb[active]
        self.provenance[centre][active] = 3

    def save(self):
        pixels = [[int(x)-self.pad, int(y), bytes(self.back[y, x]).hex(),
                   "fill" if self.provenance[y, x] == 2 else "brush"]
                  for y, x in zip(*np.nonzero(self.provenance >= 2))]
        import tempfile
        with tempfile.NamedTemporaryFile("w", dir=self.folder, delete=False) as out:
            json.dump(dict(base=self.spec["base"], pixels=pixels), out, separators=(",", ":"))
        Path(out.name).replace(self.file)

    def prepare(self, weather):
        check(weather in WEATHER, "unknown weather")
        if self.weather == weather:
            return
        effects, bands = [], []
        if weather == "still":
            self.effects, self.bands, self.weather = effects, bands, weather
            return
        # Reuse the map compiler's local paint, but defer world-space particles
        # and foreground to the current camera and visibility pass.
        for name, ink, clock, masks in paint.layers(self.rgb, self.maps, self.config, weather):
            if name in ("motion", "settle", "shadow") or name.startswith("cloud-"):
                effects.append((list(int(ink).to_bytes(3, "little")), clock, list(masks)))
        if weather in ("rain", "snow"):
            margin = self.radius
            wind = np.pad(self.maps["wind"], ((0, 0), (margin, margin)), mode="edge")
            for band, depth in enumerate((96, 188, 248)):
                paths = paint.particles(*wind.shape, True, weather, band, self.config["seed"], wind)
                bands.append((depth, list(paths)))
        self.effects, self.bands, self.weather = effects, bands, weather

    def frame(self, sample=0, camera=0, zoom=1, focus=None, weather="clear",
              sway=None, turn=None):
        integer(sample, 0, 2**63-1)
        integer(camera, -self.radius, self.radius)
        integer(zoom, 1, 8)
        fx, fy = (self.w//2, self.h//2) if focus is None else focus
        integer(fx, 0, self.w-1)
        integer(fy, 0, self.h-1)
        self.prepare(weather)
        poses = {name: sample % period * 12 // period for name, period in self.periods.items()}
        sway = poses["sway"] if sway is None else integer(sway, 0, 11)
        turn = poses["turn"] if turn is None else integer(turn, 0, 11)
        start = self.views[camera][0]
        window = np.s_[:, start:start+self.w]
        rear_x = np.arange(self.w) + start - self.pad
        local = rear_x.clip(0, self.w-1)
        rgb = self.back[window].copy()
        provenance = self.provenance[window]
        locked = self.lock[:, local] & (provenance == 1)
        for color, clock, masks in self.effects:
            active = masks[poses[clock] if clock else 0][:, local]
            rgb[active & (provenance != 0)] = color

        geometry = list(self.geometry(camera, sway, turn))
        for s, x, y, tile, _, _ in geometry:
            if "shadow" in s:
                dx, dy = s["shadow"]
                pair = overlap(self.shape, tile, x+dx, y+dy)
                if pair:
                    dst, src = pair
                    active = (tile[src][:, :, 3] != 0) & ~locked[dst]
                    rgb[dst][active] //= 2
            if "mirror" in s:
                water = s["mirror"]
                for row in range(tile.shape[0]):
                    target = 2*water - 1 - y - row
                    if water <= target < self.h:
                        ripple = (0, 1, 0, -1)[(target + poses["motion"]) % 4]
                        pair = overlap(self.shape, tile[row:row+1], x+ripple, target)
                        if pair:
                            dst, src = pair
                            stripe = tile[row:row+1][src]
                            active = (stripe[:, :, 3] != 0) & ~locked[dst]
                            rgb[dst][active] = stripe[active, :3] // 2

        owner = np.zeros(self.shape, np.uint8)
        depth = self.maps["depth"][:, local].copy()
        for index, (s, x, y, tile, cap, _) in enumerate(geometry, 1):
            pair = overlap(self.shape, tile, x, y)
            if pair:
                dst, src = pair
                solid = tile[src][:, :, 3] != 0
                rgb[dst][solid] = tile[src][solid, :3]
                if weather == "snow":
                    rgb[dst][cap[src]] = self.inks["settle"]
                owner[dst][solid] = index
                depth[dst][solid] = s["depth"]

        falling = np.zeros(self.shape, np.uint8)
        for z, paths in self.bands:
            a = self.radius - shift(camera, [z, 256])
            trace = paths[poses[weather]][:, a:a+self.w]
            enabled = (self.maps[weather] > self.threshold)[:, local]
            hit = trace & enabled & ~locked & (depth < z)
            rgb[hit] = self.inks[weather]
            falling[hit] = z

        holes = (owner == 0) & (provenance == 0)
        rgb[holes] = [255, 0, 148]

        def axis(length, centre):
            origin = min(max(centre-length//(2*zoom), 0), length-(length+zoom-1)//zoom)
            return origin + np.arange(length)//zoom

        return View(rgb, owner, falling, holes, provenance, geometry, rear_x,
                    axis(self.w, fx), axis(self.h, fy))


class View:
    def __init__(self, rgb, owner, falling, holes, provenance, geometry, rear_x, xs, ys):
        self.rgb, self.owner, self.falling, self.holes = rgb, owner, falling, holes
        self.provenance, self.geometry, self.rear_x = provenance, geometry, rear_x
        self.xs, self.ys = xs, ys

    def pixels(self):
        return self.rgb[np.ix_(self.ys, self.xs)]

    def inspect(self, px, py):
        x, y = self.xs[px], self.ys[py]
        tag = ("missing", "source", "fill", "brush")[self.provenance[y, x]]
        stack = [f"rear ({self.rear_x[x]}, {y}) · {tag}"]
        for s, left, top, tile, _, columns in self.geometry:
            u, v = x-left, y-top
            if 0 <= u < tile.shape[1] and 0 <= v < tile.shape[0] and tile[v, u, 3]:
                if columns is not None:
                    u = columns[u]
                stack.append(f"{s['id']} ({u}, {v})")
        if self.falling[y, x]:
            stack.append(f"weather {self.falling[y, x]}")
        return "  /  ".join(reversed(stack))
