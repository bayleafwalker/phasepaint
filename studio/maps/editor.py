"""Loopback map workbench. The browser owns edits and downloads projects."""

import argparse
import base64
import gzip
import io
import json
import re
import struct
import tempfile
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import paint
from paint import check, digest
from PIL import Image

HERE = Path(__file__).resolve().parent
LIFE = HERE.parents[1] / "experiments/living/lifeblood"
LIMIT = 80 * 1024**2
WEATHER = ("clear", "cloud", "rain", "snow")


def encode(data):
    return base64.b64encode(data.tobytes()).decode()


def decode(text):
    return np.frombuffer(base64.b64decode(text, validate=True), np.uint8)


def turn_length(hashes):
    """Shortest exact repeat, retaining a partial or noisy clip as one turn."""
    n = len(hashes)
    return next(
        i for i in range(1, n + 1) if n % i == 0 and hashes[:i] * (n // i) == hashes
    )


def harmonic(frames, rgb):
    """Fit the first luminance harmonic of an evenly sampled turn, streaming."""
    wave = np.zeros(rgb.shape[:2], np.complex64)
    hashes = []
    for i, path in enumerate(frames):
        frame = paint.source(path)
        check(frame.shape == rgb.shape, f"frame {i + 1} size differs")
        hashes.append(digest(frame.tobytes()))
        luminance = frame.astype(np.float32) @ [0.21, 0.72, 0.07]
        wave += luminance * np.exp(2j * np.pi * i / len(frames))
        if not i:
            first = luminance
    period = turn_length(hashes)
    if period < len(frames):
        # The first harmonic of two identical turns cancels out. Refit one.
        fitted, verified, seam = harmonic(frames[:period], rgb)
        check(verified == hashes[:period], "sequence changed during fit")
        return fitted, hashes, seam
    seam = float(np.mean(abs(luminance - first)))
    amplitude = (
        np.abs(wave) * (2 / len(frames)) if len(frames) > 1 else np.zeros_like(first)
    )
    # The glint is visible at phase and phase - 1.
    phase = (np.angle(wave) / (2 * np.pi) + 1 / 12) % 1
    return (
        {
            "motion": np.where(
                amplitude >= 4, np.minimum(255, amplitude * 6), 0
            ).astype("B"),
            "phase": (phase * 256).astype("B"),
        },
        hashes,
        seam,
    )


def proposals(rgb, horizon, depth=None):
    maps = paint.propose(rgb, horizon)
    z = (maps["depth"] if depth is None else depth).astype(int)
    maps["settle"] = (np.diff(z, axis=0, prepend=z[:1]) > 48).astype("B") * 255
    slope = np.diff(z, axis=1, prepend=z[:, :1])
    maps["normal"] = np.clip(128 - slope, 0, 255).astype("B")
    maps["light"] = np.max(rgb, axis=2)
    maps["shadow"] = (z >= 64).astype("B") * 180
    return maps


def start(paths, horizon, colors, front):
    path = paths[0]
    if isinstance(path, Path) and (path / "editor.json").is_file():
        check(len(paths) == 1, "expected one map project")
        return read_project(path)
    if isinstance(path, Path) and path.suffix.lower() == ".zip":
        check(
            len(paths) == 1 and path.stat().st_size <= LIMIT, "expected one project ZIP"
        )
        return unpack(path.read_bytes())
    legacy = isinstance(path, Path) and path.is_dir()
    with tempfile.TemporaryDirectory() as tmp:
        folder = path if legacy else Path(tmp) / "project"
        if legacy:
            check(len(paths) == 1, "expected one map directory")
        else:
            paint.initialise(path, folder, horizon, colors, front)
        base, m, c = paint.load(folder)
    rgb = base if legacy else paint.source(path)
    h = horizon if horizon is not None else len(rgb) * 2 // 3
    auto = proposals(rgb, h)
    if not legacy:
        c["version"] = 2
        c["inks"]["shadow"] = "#394965"
        m.update(auto)
        if "front" in m:
            c["mirror"] = 0
            m["pool"] = np.full(base.shape[:2], 255, np.uint8)
    track, hashes, seam = {}, [], None
    if len(paths) > 1:
        track, hashes, seam = harmonic(paths, rgb)
        m.update(track)
        c["periods"]["motion"] = max(12, turn_length(hashes))
    active = {k: encode(v) for k, v in m.items() if k != "front"}
    marks = np.full(base.shape[:2], int(legacy), np.uint8)
    return {
        "config": c,
        "weather": "snow",
        "horizon": h,
        "base": encode(base),
        "source": encode(rgb),
        "front": encode(m["front"]) if "front" in m else None,
        "maps": active,
        "edits": dict.fromkeys(active, encode(marks)),
        "recipe": {
            "version": 1,
            "source": digest(rgb.tobytes()),
            "frames": hashes,
            "turn": turn_length(hashes) if hashes else 0,
            "seam": seam,
            "track": {k: encode(v) for k, v in track.items()},
        },
    }


def arrays(state):
    w, h = state["config"]["size"]
    check(
        type(w) is int and type(h) is int and 1 <= w <= 1720 and 2 <= h <= 720,
        "invalid dimensions",
    )
    check(type(state["horizon"]) is int and 0 < state["horizon"] < h, "invalid horizon")
    check(state["weather"] in WEATHER, "invalid weather")
    names = set(paint.MAPS)
    if state["config"]["version"] == 2:
        names.update(paint.LIGHT_MAPS)
    if state["config"]["sway"] is not None:
        names.add("cap")
    if "mirror" in state["config"]:
        names.add("pool")
    if "shore" in state["config"]:
        names.add("shore")
    check(
        names == state["maps"].keys() == state["edits"].keys(),
        "missing or unknown maps",
    )
    result = {}
    for key in names:
        plane = decode(state["maps"][key])
        mask = decode(state["edits"][key])
        check(plane.size == mask.size == w * h and mask.max() <= 1, "invalid " + key)
        result[key] = plane.reshape(h, w)
    return result


def suggest(state):
    m = arrays(state)
    rgb = decode(state["source"]).reshape(*m["depth"].shape, 3)
    auto = proposals(rgb, state["horizon"], m["depth"])
    result = {k: encode(v) for k, v in auto.items() if k in m}
    result.update(state["recipe"]["track"])
    if "pool" in m:
        result["pool"] = encode(np.full_like(m["pool"], 255))
    if "shore" in m:
        result["shore"] = encode(np.full_like(m["shore"], 128))
    if "cap" in m:
        solid = decode(state["front"]).reshape(*m["cap"].shape, 4)[:, :, 3] > 0
        cap = (solid & ~np.roll(solid, 1, axis=0)).astype("B") * 255
        cap[0] = solid[0] * 255
        result["cap"] = encode(cap)
    return result


def write(state, folder):
    m = arrays(state)
    c = state["config"]
    shape = m["depth"].shape
    src = decode(state["source"]).reshape(*shape, 3)
    recipe = state["recipe"]
    check(
        recipe["version"] == 1 and digest(src.tobytes()) == recipe["source"],
        "source revision changed",
    )
    frames, seam = recipe["frames"], recipe["seam"]
    check(
        isinstance(frames, list)
        and (
            not frames
            and seam is None
            or len(frames) >= 2
            and frames[0] == recipe["source"]
            and all(
                isinstance(v, str) and re.fullmatch("[0-9a-f]{64}", v) for v in frames
            )
            and type(seam) in (float, int)
            and 0 <= seam <= 255
        ),
        "invalid motion recipe",
    )
    check(
        recipe["turn"] == (turn_length(frames) if frames else 0), "invalid motion turn"
    )
    check(
        recipe["track"].keys() == ({"motion", "phase"} if recipe["frames"] else set())
        and all(decode(v).size == src.size // 3 for v in recipe["track"].values()),
        "invalid motion proposal",
    )
    (folder / "maps.json").write_text(json.dumps(c, indent=2))
    (folder / "editor.json").write_text(
        json.dumps({k: state[k] for k in ("weather", "horizon", "recipe")})
    )
    for k, plane in m.items():
        Image.fromarray(plane).save(folder / (k + ".png"))
        marks = decode(state["edits"][k]).reshape(shape)
        Image.fromarray(marks * 255).save(folder / ("edits-" + k + ".png"))
    for k, channels in (("source", 3), ("base", 3), ("front", 4)):
        if state[k] is not None:
            data = decode(state[k]).reshape(*shape, channels)
            Image.fromarray(data).save(folder / (k + ".png"))
    return paint.load(folder)


def build(state):
    with tempfile.TemporaryDirectory() as tmp:
        return paint.compile_maps(*write(state, Path(tmp)), state["weather"])[0]


def lighting(state):
    """Bundle named materials with one validated weather geometry."""
    with tempfile.TemporaryDirectory() as tmp:
        rgb, maps, config = write(state, Path(tmp))
    packed, index = paint.compile_maps(
        rgb, maps, config, state["weather"], isolate_locks=True
    )
    raw = gzip.decompress(packed)
    pixels = rgb.astype(np.uint32) @ [1, 256, 65536]
    materials = []
    at = 28
    names = ["base"] + [row["id"] for row in index]
    for i, name in enumerate(names):
        row = {
            "name": name,
            "pinned": name.startswith("locked-"),
            "depth": 128,
            "wet": 0,
            "light": 255,
        }
        if name == "base" or name.startswith("ink-"):
            # Read the actual ordered layer colour, including the fill.
            rgb24 = int.from_bytes(raw[at : at + 3], "little")
            region = (pixels == rgb24) & (maps["lock"] == 0)
            if not region.any():
                row["pinned"] = True
            else:
                row["depth"] = round(float(maps["depth"][region].mean()))
                row["wet"] = round(float(maps["rain"][region].mean()))
                if "light" in maps:
                    row["light"] = round(float(maps["light"][region].mean()))
        if name.startswith("wet-"):
            row["wet"] = 255
        if name.startswith("mirror-"):
            row["follow"] = names.index(name.removeprefix("mirror-"))
        materials.append(row)
        if i:
            at += index[i - 1]["bytes"]
        else:
            at = 32 + 12 * len(paint.CLOCKS)
    header = json.dumps(
        {
            "source": state["recipe"]["source"],
            "weather": state["weather"],
            "clocks": list(paint.CLOCKS),
            "inks": materials,
            "digest": digest(raw),
        },
        separators=(",", ":"),
    ).encode()
    return (
        b"MPL1"
        + struct.pack("<I", len(header))
        + header
        + bytes.fromhex(digest(header))
        + packed
    )


def archive(state):
    buf = io.BytesIO()
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(buf, "w") as out:
        folder = Path(tmp)
        write(state, folder)
        for path in sorted(folder.iterdir()):
            out.writestr(path.name, path.read_bytes())
    return buf.getvalue()


def unpack(data):
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(io.BytesIO(data)) as z:
        folder = Path(tmp)
        names = z.namelist()
        check(
            len(names) <= 40
            and len(set(names)) == len(names)
            and sum(i.file_size for i in z.infolist()) <= LIMIT,
            "invalid project size",
        )
        for name in names:
            check(
                name == Path(name).name and name.endswith((".png", ".json")),
                "invalid project filename",
            )
            (folder / name).write_bytes(z.read(name))
        return read_project(folder)


def read_project(folder):
    base, m, c = paint.load(folder)
    info = json.loads((folder / "editor.json").read_text())
    check(info.keys() == {"weather", "horizon", "recipe"}, "unknown editor metadata")
    front = m.pop("front", None)
    edits = {}
    for k in m:
        with Image.open(folder / ("edits-" + k + ".png")) as im:
            check(im.size == tuple(c["size"]) and im.mode == "L", "invalid edits " + k)
            pixels = np.asarray(im)
            check(np.isin(pixels, [0, 255]).all(), "nonbinary edits " + k)
            edits[k] = encode(pixels > 0)
    source = paint.source(folder / "source.png")
    check(source.shape == base.shape, "source size changed")
    state = dict(
        **info,
        config=c,
        base=encode(base),
        source=encode(source),
        maps={k: encode(v) for k, v in m.items()},
        edits=edits,
        front=encode(front) if front is not None else None,
    )
    with tempfile.TemporaryDirectory() as tmp:
        write(state, Path(tmp))
    return state


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'",
        )
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        files = {
            "/": (HERE / "editor.html", "text/html"),
            "/editor.css": (HERE / "editor.css", "text/css"),
            "/gradient.mjs": (HERE / "gradient.mjs", "text/javascript"),
            "/editor.mjs": (HERE / "editor.mjs", "text/javascript"),
            "/program.mjs": (LIFE / "program.mjs", "text/javascript"),
            "/life.wasm": (LIFE / "life.wasm", "application/wasm"),
        }
        if self.path == "/favicon.ico":
            return self.reply(b"", "image/x-icon", 204)
        if self.path not in files or self.headers.get("Host") != self.server.host:
            return self.send_error(404)
        path, mime = files[self.path]
        self.reply(path.read_bytes(), mime)

    def do_POST(self):
        if (
            self.headers.get("Host") != self.server.host
            or self.headers.get("Origin") != "http://" + self.server.host
        ):
            return self.send_error(403)
        try:
            n = int(self.headers["Content-Length"])
            check(0 <= n <= LIMIT, "project exceeds 80 MiB")
            body = self.rfile.read(n)
            if self.path == "/initial":
                result = self.server.initial
            elif self.path == "/open":
                result = unpack(body)
            elif self.path == "/png":
                result = start([io.BytesIO(body)], None, 48, None)
            elif self.path == "/mask":
                with Image.open(io.BytesIO(body)) as im:
                    check(
                        im.format == "PNG"
                        and im.mode == "L"
                        and im.n_frames == 1
                        and im.width <= 1720
                        and im.height <= 720,
                        "expected 8-bit grayscale PNG",
                    )
                    result = {"size": list(im.size), "data": encode(np.asarray(im))}
            elif self.path == "/suggest":
                result = suggest(json.loads(body))
            elif self.path == "/lighting":
                return self.reply(
                    lighting(json.loads(body)), "application/octet-stream"
                )
            elif self.path in ("/archive", "/build"):
                action = build if self.path == "/build" else archive
                return self.reply(action(json.loads(body)), "application/octet-stream")
            else:
                return self.send_error(404)
            self.reply(json.dumps(result).encode(), "application/json")
        except (
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            IndexError,
            OSError,
            RuntimeError,
            zipfile.BadZipFile,
            Image.DecompressionBombError,
        ) as exc:
            self.reply(str(exc).encode(), "text/plain", 400)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="+", type=Path)
    parser.add_argument("--horizon", type=int)
    parser.add_argument("--colors", type=int, default=48)
    parser.add_argument("--front", type=Path)
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    initial = start(args.source, args.horizon, args.colors, args.front)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.host = "127.0.0.1:" + str(server.server_port)
        server.initial = initial
        print("http://" + server.host, flush=True)
        server.serve_forever()
