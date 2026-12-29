"""Offline editable weather and phase maps for the Lifeblood span reader."""

import argparse
import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

MAPS = ("depth", "cloud", "rain", "snow", "settle", "motion", "phase", "wind", "lock")
LIGHT_MAPS = ("normal", "light", "shadow")
CLOCKS = {"cloud": 96, "motion": 24, "rain": 12, "snow": 48, "sway": 60}
POSES = 12
HZ = 12
STRIDE = 1720
MAX_BYTES = 32 * 1024**2


def check(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def source(path):
    with Image.open(path) as im:
        check(im.format == "PNG" and im.n_frames == 1, "expected a single PNG")
        check(
            1 <= im.width <= STRIDE and 1 <= im.height <= 720,
            "canvas exceeds 1720 × 720",
        )
        check(
            im.mode in ("RGB", "RGBA", "P", "L"),
            "expected 8-bit RGB, indexed or grayscale",
        )
        rgba = np.asarray(im.convert("RGBA"))
        check(np.all(rgba[:, :, 3] == 255), "supply an opaque base painting")
        return rgba[:, :, :3].copy()


def propose(rgb, horizon):
    """Suggest relative depth from sky-connected colours and a ground ramp."""
    h, w = rgb.shape[:2]
    y, x = np.indices((h, w))
    check(0 < horizon < h, "horizon must lie inside the painting")
    light = rgb.astype(np.int32) @ [54, 183, 19] // 256
    # Reject strong local transitions during a flood from the upper border.
    delta = np.max(
        np.stack(
            [
                nd.maximum_filter(c, 3) - nd.minimum_filter(c, 3)
                for c in rgb.transpose(2, 0, 1)
            ]
        ),
        axis=0,
    )
    sky = nd.binary_propagation(y == 0, mask=(y < horizon) & (delta < 35))
    depth = np.where(
        sky,
        0,
        np.where(
            y < horizon, 104, 120 + 110 * (y - horizon) // max(1, h - 1 - horizon)
        ),
    )
    phase = (x * 5 + y * 17 + light // 4) % 256
    # Highlight coherent horizontal texture below the horizon.
    vertical = np.abs(light - np.roll(light, 1, axis=0))
    horizontal = np.abs(light - np.roll(light, 1, axis=1))
    motion = (y >= horizon) & (vertical > 16) & (vertical > 2 * horizontal)
    ledge = (depth > np.roll(depth, 1, axis=0) + 48) & (y > 0)
    return {
        k: v.astype(np.uint8)
        for k, v in {
            "depth": depth,
            "cloud": sky * 255,
            "rain": np.full_like(x, 255),
            "snow": np.full_like(x, 255),
            "settle": ledge * 255,
            "motion": motion * 180,
            "phase": phase,
            "wind": np.full_like(x, 144),
            "lock": x * 0,
        }.items()
    }


def foreground(path, size):
    with Image.open(path) as im:
        check(
            im.format == "PNG"
            and im.n_frames == 1
            and im.mode == "RGBA"
            and im.size == size,
            "foreground must be an aligned RGBA PNG",
        )
        data = np.array(im)
    check(np.isin(data[:, :, 3], [0, 255]).all(), "foreground needs binary alpha")
    check(data[:, :, 3].any(), "empty foreground")
    return data


def initialise(asset, folder, horizon, colors, front=None):
    rgb = source(asset)
    maps = propose(rgb, horizon if horizon is not None else rgb.shape[0] * 2 // 3)
    # Anchor cloud tints to the source sky instead of flattening its gradient.
    sky = rgb[maps["cloud"] > 0]
    shade = np.median(sky, axis=0)
    tint = (
        "#"
        + bytes(
            (0.78 * shade + 0.22 * np.array([142, 137, 205])).astype(np.uint8)
        ).hex()
    )
    im = Image.fromarray(rgb)
    if colors is not None:
        check(1 <= colors <= 56, "explicit palette budget must be 1..56")
        im = im.quantize(colors=colors, dither=Image.Dither.NONE).convert("RGB")
    check(
        im.getcolors(56) is not None,
        "more than 56 colours, choose --colors 56 or prepare a reduced plate",
    )
    if front:
        owner = foreground(front, im.size)
        solid = owner[:, :, 3] > 0
        check(not solid[:, [0, -1]].any(), "leave a pixel each side for sway")
        top = solid & ~np.roll(solid, 1, axis=0)
        top[0] = solid[0]
    folder.mkdir()
    if front:
        Image.fromarray(owner).save(folder / "front.png")
        Image.fromarray(top.astype(np.uint8) * 255).save(folder / "cap.png")
    im.save(folder / "base.png")
    for key, data in maps.items():
        Image.fromarray(data).save(folder / (key + ".png"))
    config = {
        "version": 1,
        "base": digest(im.tobytes()),
        "size": list(im.size),
        "original": digest(rgb.tobytes()),
        "periods": CLOCKS,
        "seed": 41,
        "sway": [0, 0, 1, 1, 1, 0, 0, 0, -1, -1, -1, 0] if front else None,
        "inks": {
            "cloud": tint,
            "motion": "#8dd4cd",
            "rain": "#91abbf",
            "snow": "#e1ecf5",
            "settle": "#c6dae4",
        },
    }
    (folder / "maps.json").write_text(json.dumps(config, indent=2) + "\n")


def load(folder):
    check((folder / "maps.json").stat().st_size <= 65536, "oversized map manifest")
    config = json.loads((folder / "maps.json").read_text())
    check(
        isinstance(config, dict)
        and set(config) - {"mirror", "shore"}
        == {"version", "base", "size", "original", "sway", "periods", "seed", "inks"}
        and config["version"] in (1, 2),
        "unknown map project schema",
    )
    rgb = source(folder / "base.png")
    h, w = rgb.shape[:2]
    check(
        config["size"] == [w, h] and digest(rgb.tobytes()) == config["base"],
        "base painting changed",
    )
    check(type(config["seed"]) is int and 0 <= config["seed"] < 2**32, "invalid seed")
    periods = config["periods"]
    check(
        isinstance(periods, dict)
        and set(periods) == set(CLOCKS)
        and all(type(v) is int and POSES <= v <= 0xFFFFFFFF for v in periods.values()),
        "invalid clock periods",
    )
    inks = config["inks"]
    check(
        isinstance(inks, dict)
        and set(inks)
        == (set(CLOCKS) - {"sway"})
        | {"settle"}
        | ({"shadow"} if config["version"] == 2 else set()),
        "invalid ink names",
    )
    for v in inks.values():
        check(
            isinstance(v, str)
            and len(v) == 7
            and v[0] == "#"
            and len(bytes.fromhex(v[1:])) == 3,
            "invalid ink",
        )
    maps = {}
    names = MAPS + (LIGHT_MAPS if config["version"] == 2 else ())
    if "mirror" in config:
        check(
            config["sway"] is not None
            and type(config["mirror"]) is int
            and 0 <= config["mirror"] < h,
            "invalid waterline",
        )
        names += ("pool",)
    if "shore" in config:
        check(config["shore"] is True and "mirror" in config, "invalid shoreline")
        names += ("shore",)
    for key in names:
        with Image.open(folder / (key + ".png")) as im:
            check(
                im.format == "PNG"
                and im.mode == "L"
                and im.n_frames == 1
                and im.size == (w, h),
                key + " must be an aligned 8-bit grayscale PNG",
            )
            maps[key] = np.array(im)
    check(np.isin(maps["lock"], [0, 255]).all(), "lock requires binary values")
    path = config["sway"]
    if path is not None:
        check(
            isinstance(path, list)
            and len(path) == POSES
            and all(type(x) is int and abs(x) < w for x in path),
            "sway requires twelve integer offsets",
        )
        front = foreground(folder / "front.png", (w, h))
        with Image.open(folder / "cap.png") as im:
            check(
                im.mode == "L"
                and im.size == (w, h)
                and im.format == "PNG"
                and im.n_frames == 1,
                "cap must be aligned grayscale",
            )
            cap = np.array(im)
        solid = front[:, :, 3] > 0
        check(not ((cap != 0) & ~solid).any(), "snow cap outside foreground")
        xs = np.where(solid)[1]
        check(
            xs.min() + min(path) >= 0 and xs.max() + max(path) < w,
            "foreground clips during sway",
        )
        for dx in set(path):
            check(
                not (np.roll(solid, dx, axis=1) & (maps["lock"] != 0)).any(),
                "foreground crosses lock",
            )
        maps.update(front=front, cap=cap)
    return rgb, maps, config


def layers(rgb, maps, config, weather, *, isolate_locks=False):
    """Yield ink, clock and masks in far-to-near compositing order."""
    h, w = rgb.shape[:2]
    packed = rgb.astype(np.uint32) @ [1, 256, 65536]
    palette, counts = np.unique(packed, return_counts=True)
    check(len(palette) <= 56, "base exceeds the palette budget")
    fill = int(palette[counts.argmax()])
    yield "base", fill, None, [None]
    for i, ink in enumerate(palette):
        if ink != fill:
            yield "ink-" + str(i), int(ink), None, [packed == ink]

    if isolate_locks:
        # Keep a locked pixel independent even when another surface shares its ink.
        for i, ink in enumerate(palette):
            locked = (maps["lock"] != 0) & (packed == ink)
            if locked.any() and ((maps["lock"] == 0) & (packed == ink)).any():
                yield "locked-" + str(i), int(ink), None, [locked]

    inks = {
        k: int.from_bytes(bytes.fromhex(v[1:]), "little")
        for k, v in config["inks"].items()
    }
    free = maps["lock"] == 0
    depth = maps["depth"]
    rng = np.random.default_rng(config["seed"])
    # Stable per-pixel coverage avoids sparkling when a probability map is edited.
    threshold = rng.integers(0, 255, (h, w), dtype=np.uint8)

    def enabled(key):
        return free & (threshold < maps[key])

    if weather != "clear":
        # Break up the envelope with detail at two finer scales. Advect
        # only a few pixels per turn, with phase-varying billowing.
        field = np.zeros((h, w), np.float32)
        for radius, strength in ((16, 1.0), (5, 0.6), (1, 0.23)):
            noise = rng.random((h, w), dtype=np.float32)
            band = nd.gaussian_filter(noise, (radius * 0.4, radius * 1.7), mode="wrap")
            field += strength * (band - band.mean()) / max(1e-5, float(band.std()))
        accept = enabled("cloud") & (depth < 64)
        base = np.array(list(bytes.fromhex(config["inks"]["cloud"][1:])))
        # Retain depth and colour variation within differently lit sky regions.
        if accept.any():
            light = rgb.astype(np.int32) @ [54, 183, 19]
            cuts = np.quantile(light[accept], [0.33, 0.67])
            zones = np.digitize(light, cuts)
            for zone in range(3):
                region = accept & (zones == zone)
                if not region.any():
                    continue
                local = np.median(rgb[region], axis=0)
                color = np.rint(0.68 * local + 0.32 * base).astype(np.uint8)
                yield (
                    "cloud-" + str(zone),
                    int.from_bytes(color.tobytes(), "little"),
                    "cloud",
                    cloud_masks(field, region, maps["wind"]),
                )

        if "shadow" in maps:
            # One horizontal normal component, centred on a frontal surface.
            response = maps["light"].astype(float) * maps["normal"] / 128
            shade = maps["shadow"] * np.clip(response, 0, 255) / 255
            region = free & (threshold < shade)
            if region.any():
                yield (
                    "shadow",
                    inks["shadow"],
                    "cloud",
                    cloud_masks(field, region, maps["wind"]),
                )

    yield from surface(maps, enabled, inks, weather)
    if weather in ("rain", "snow"):
        # Weather is drawn back to front. The moving surface is already in
        # place. A particle only covers it if it is nearer than that surface.
        for band, z in enumerate((96, 188, 248)):
            if band == 2:
                yield from moving_front(maps, config, weather, inks, threshold)
            accept = enabled(weather) & (depth < z)
            yield (
                weather + "-" + str(z),
                inks[weather],
                weather,
                particles(h, w, accept, weather, band, config["seed"], maps["wind"]),
            )
    else:
        yield from moving_front(maps, config, weather, inks, threshold)


def moving_front(maps, config, weather, inks, threshold):
    if "front" not in maps:
        return
    front = maps["front"]
    packed = front[:, :, :3].astype(np.uint32) @ [1, 256, 65536]
    solid = front[:, :, 3] != 0
    colors = np.unique(packed[solid])
    check(len(colors) <= 64, "foreground exceeds the LFB1 layer budget")
    path = config["sway"]
    if config.get("mirror"):
        yield from receiver(
            maps, config, weather, inks, threshold, solid, packed, colors
        )
        return
    for i, ink in enumerate(colors):
        mask = solid & (packed == ink)
        yield (
            "front-" + str(i),
            int(ink),
            "sway",
            (np.roll(mask, dx, axis=1) for dx in path),
        )
    if weather == "snow":
        cap = maps["cap"] > threshold
        yield "cap", inks["settle"], "sway", (np.roll(cap, dx, axis=1) for dx in path)


def receiver(maps, config, weather, inks, threshold, solid, packed, colors):
    """The cutout samples world shelter before projecting its own reflection."""
    line = config["mirror"]
    extent = min(line, len(solid) - line)
    path = config["sway"]
    pool = (maps["pool"] > threshold) & (maps["lock"] == 0)
    rain = maps["rain"] > threshold
    projected = None
    if "shore" in maps and np.any(maps["shore"] != 128):
        # Inverse mapping avoids holes on a tilted waterline. Each receiver
        # can see at most one cutout pixel, never a previously drawn reflection.
        height, width = solid.shape
        y = np.arange(height, dtype=np.int16)[:, None]
        level = maps["shore"].astype(np.int16) - 128 + line
        source_y = 2 * level - 1 - y
        valid = pool & (y >= level) & (source_y >= 0)
        targets = np.flatnonzero(valid)
        sources = source_y[valid].astype(np.intp) * width + targets % width
        projected = (targets, sources)

    def glaze(ink, tint, a, b):
        return sum(
            ((a * (int(ink) >> shift & 255) + b * (tint >> shift & 255) + 50) // 100)
            << shift
            for shift in (0, 8, 16)
        )

    def poses(local, wet, mirrored):
        for dx in path:
            world = np.roll(local, dx, axis=1)
            if wet is not None:
                world &= rain if wet else ~rain
            if mirrored:
                image = np.zeros_like(world)
                if projected is None:
                    image[line : line + extent] = world[line - extent : line][::-1]
                    world = image & pool
                else:
                    targets, sources = projected
                    image.ravel()[targets] = world.ravel()[sources]
                    world = image
            yield world

    def parts():
        for i, ink in enumerate(colors):
            local = solid & (packed == ink)
            if weather == "rain":
                yield f"front-{i}", int(ink), local, False
                yield f"wet-{i}", glaze(ink, inks["rain"], 69, 16), local, True
            else:
                yield f"front-{i}", int(ink), local, None
        if weather == "snow":
            # Average dwell in the open in cutout coordinates. Deposits follow
            # their surface under shelter instead of blinking at the boundary.
            exposure = sum(
                np.roll(maps["snow"].astype(np.uint16), -dx, axis=1) for dx in path
            )
            cap = maps["cap"].astype(np.uint32) * exposure > threshold.astype(
                np.uint32
            ) * (255 * len(path))
            yield "cap", inks["settle"], cap, None

    for mirror in (True, False):
        for name, ink, local, wet in parts():
            if mirror:
                name = "mirror-" + name
                ink = glaze(ink, inks["motion"], 55, 15)
            yield name, ink, "sway", poses(local, wet, mirror)


def cloud_masks(field, region, wind):
    y, x = np.indices(field.shape)
    drift = (wind.astype(np.float32) - 128) / 32
    for i in range(POSES):
        angle = 2 * np.pi * i / POSES
        shift = np.rint(3 * drift * np.sin(angle)).astype(np.int32)
        source_x = np.clip(x - shift, 0, field.shape[1] - 1)
        yield region & (field[y, source_x] > 1.99 + 0.17 * np.cos(angle + field * 0.6))


def surface(maps, enabled, inks, weather):
    # A two-colour local cycle alternates the original ink and a moving glint.
    active = enabled("motion")
    phase = maps["phase"].astype(np.int32) * POSES // 256
    yield (
        "motion",
        inks["motion"],
        "motion",
        (active & ((phase - i) % POSES < 2) for i in range(POSES)),
    )
    if weather == "snow":
        yield "settle", inks["settle"], None, [enabled("settle")]


def particles(h, w, accept, weather, band, seed, wind):
    rng = np.random.default_rng([seed, band, int(weather == "rain")])
    rain = weather == "rain"
    step = ((2, 3, 5) if rain else (1, 2, 3))[band]
    # Every trace has its own birth phase and origin. Clip strokes to
    # the viewport instead of repeating short tiles in visible columns.
    margin = POSES * step
    n = max(1, (w + 32) * (h + margin) // ((380 if rain else 470) * (3 - band)))
    x = rng.integers(-16, w + 16, n)
    y = rng.integers(-margin, h, n)
    offset = rng.integers(0, POSES, n)
    slope = (wind[y.clip(0, h - 1), x.clip(0, w - 1)].astype(float) - 128) / 128
    for i in range(POSES):
        trace = np.zeros((h, w), bool)
        age = (offset + i) % POSES
        for k in range(step if rain else 1):
            t = age * step + k
            flutter = 0 if rain else (band + 1) * np.sin(age * np.pi / 6 + x)
            xx = x + np.rint(slope * t + flutter).astype(int)
            yy = y + t
            inside = (xx >= 0) & (xx < w) & (yy >= 0) & (yy < h)
            trace[yy[inside], xx[inside]] = True
        yield trace & accept


def runs(mask):
    edges = np.diff(mask, axis=1, prepend=False, append=False)
    y, x = np.nonzero(edges)
    return (y * STRIDE + x).astype("<u4").tobytes()


def words(*values):
    return struct.pack("<" + "I" * len(values), *values)


def compile_maps(rgb, maps, config, weather, *, isolate_locks=False):
    check(weather in ("clear", "cloud", "rain", "snow"), "unknown weather")
    h, w = rgb.shape[:2]
    clocks = list(CLOCKS)
    source_layers = iter(
        layers(rgb, maps, config, weather, isolate_locks=isolate_locks)
    )
    _, fill, _, _ = next(source_layers)
    out = bytearray(words(0x3142464C, w, h, HZ, len(clocks), 0, 0, fill | 0xFF000000))
    for key in clocks:
        out.extend(words(config["periods"][key], 1, 0))
    index = []
    work = 0
    for name, ink, clock, masks in source_layers:
        count = POSES if clock else 1
        start = len(out)
        out.extend(words(ink | 0xFF000000, clocks.index(clock) if clock else 64, count))
        positions = len(out)
        out.extend(bytes(4 * (count + 1)))
        covered = 0
        for i, mask in enumerate(masks):
            size = int(mask.sum())
            work += size
            covered += size
            check(work <= 64000000, "LFB1 pose coverage exceeds 64 million pixels")
            struct.pack_into("<I", out, positions + 4 * i, len(out) // 4)
            out.extend(runs(mask))
            check(len(out) <= MAX_BYTES, "LFB1 exceeds 32 MiB")
        struct.pack_into("<I", out, positions + 4 * count, len(out) // 4)
        if not covered:
            del out[start:]
            continue
        check(
            len(index) < 64, "more than 64 inks, reduce the base or foreground palette"
        )
        index.append(
            {"id": name, "clock": clock, "painted": covered, "bytes": len(out) - start}
        )
    if not index:
        # LFB1 requires a layer even for a single flat plate.
        offset = len(out) // 4 + 5
        out.extend(words(fill | 0xFF000000, 64, 1, offset, offset))
        index.append({"id": "flat", "clock": None, "painted": 0, "bytes": 20})
    struct.pack_into("<I", out, 20, len(index))
    return gzip.compress(bytes(out), compresslevel=9, mtime=0), index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init")
    init.add_argument("asset", type=Path)
    init.add_argument("folder", type=Path)
    init.add_argument("--front", type=Path)
    init.add_argument("--horizon", type=int)
    init.add_argument("--colors", type=int)
    build = commands.add_parser("build")
    build.add_argument("folder", type=Path)
    build.add_argument("destination", type=Path)
    build.add_argument(
        "--weather", choices=["clear", "cloud", "rain", "snow"], required=True
    )
    args = parser.parse_args()
    if args.command == "init":
        initialise(args.asset, args.folder, args.horizon, args.colors, args.front)
        return
    rgb, maps, config = load(args.folder)
    pack, index = compile_maps(rgb, maps, config, args.weather)
    report = {
        "weather": args.weather,
        "config": config,
        "maps": {k: digest(v.tobytes()) for k, v in maps.items()},
        "layers": index,
        "compressed_bytes": len(pack),
        "sha256": digest(pack),
    }
    args.destination.mkdir()
    (args.destination / "demo.qfp.gz").write_bytes(pack)
    (args.destination / "report.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
