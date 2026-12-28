"""Fit a short clip to native Phasepaint palette tracks."""
import argparse
import gzip
import json
import math
from pathlib import Path
import struct
import subprocess

import numpy as np

W, H, SCALE = 1720, 720, 10
T, PHASES = 384, 16
STRIDE = T // PHASES
RESOLUTIONS = tuple(i for i in range(16, T+1, 16) if T % i == 0)
GRID = (H // SCALE, W // SCALE)


def decode(path, seconds):
    """Resample the first seconds onto the native clock and a coarse painting grid."""
    if not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("duration must be finite and positive")
    h, w = GRID
    filters = (f"setpts=PTS-STARTPTS,fps={T}/{seconds}:round=near,"
               f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=area,"
               f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2")
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-nostdin", "-i", path.resolve(),
        "-vf", filters, "-frames:v", str(T), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
    if len(raw) != T*h*w*3:
        raise ValueError("clip too short for requested duration")
    return np.frombuffer(raw, np.uint8).reshape(T, h*w, 3).transpose(1, 0, 2)


def dictionary(curves, phases):
    # Consecutive rows are alternative starting positions on the same curve.
    ticks = curves.shape[1]
    times = (np.arange(ticks) + np.arange(phases)[:, None]*(ticks//phases)) % ticks
    return curves[:, times].reshape(-1, ticks, 3)


def assign(traces, choices):
    # Squared distance without the term common to all candidates.
    c = choices.reshape(len(choices), -1).astype(np.float64)
    penalty = (c*c).sum(axis=1)/2
    indices = np.empty(len(traces), dtype=np.int32)
    for i in range(0, len(traces), 512):
        batch = traces[i:i+512].reshape(-1, c.shape[1]).astype(np.float64)
        indices[i:i+512] = (batch @ c.T - penalty).argmax(axis=1)
    return indices


def train(traces, budget, phases):
    # Deterministic subsample, farthest-first seeding, then cyclic Lloyd updates.
    rng = np.random.default_rng(42)
    sample = traces[rng.choice(len(traces), min(len(traces), 1024), replace=False)].astype(float)
    best = np.full(len(sample), np.inf)
    curves = []
    for _ in range(budget):
        curve = sample[best.argmax()]
        curves.append(curve)
        choices = dictionary(curve[None], phases)
        error = sample - choices[assign(sample, choices)]
        best = np.minimum(best, (error*error).sum(axis=(1, 2)))
        if not best.any():
            break
    curves = np.stack(curves)
    for _ in range(6):
        keys = assign(sample, dictionary(curves, phases))
        groups, offsets = np.divmod(keys, phases)
        ticks = traces.shape[1]
        times = (np.arange(ticks) - offsets[:, None]*(ticks//phases)) % ticks
        aligned = sample[np.arange(len(sample))[:, None], times]
        updated = curves.copy()
        for i in np.unique(groups):
            updated[i] = aligned[groups == i].mean(axis=0)
        if np.array_equal(updated, curves):
            break
        curves = updated
    return curves.round().astype(np.uint8)


def fit(traces, budget=16, rotate=True, *, phases=PHASES, raw=False):
    """Input shape (pixel, tick, RGB). A negative key means keep the static plate."""
    if not 1 <= budget <= 256:
        raise ValueError("expected 1..256 curves")
    if phases not in RESOLUTIONS or traces.shape[1] % phases:
        raise ValueError("phase resolution must divide the trace length and be a multiple of 16")
    if phases*budget > 16384:
        raise ValueError("dictionary exceeds 16384 starting positions")
    plate = traces.mean(axis=1).round().astype(np.uint8)
    keys = np.full(len(plate), -1, dtype=np.int32)
    moving = np.flatnonzero((traces != plate[:, None]).any(axis=(1, 2)))
    if not len(moving):
        return plate, keys, np.empty((0, T, 3), np.uint8)
    phases = phases if rotate else 1
    curves = train(traces[moving], budget, phases)
    choices = dictionary(curves, phases)
    ids = assign(traces[moving], choices)
    # Reject a curve wherever an untracked pixel is just as good or better.
    for i in range(0, len(moving), 512):
        idx = moving[i:i+512]
        match = ids[i:i+512]
        target = traces[idx].astype(float)
        still = ((target - plate[idx, None])**2).sum(axis=(1, 2))
        cost = ((target - choices[match])**2).sum(axis=(1, 2))
        keep = cost < still
        keys[idx[keep]] = match[keep] if rotate else match[keep] * PHASES
    if raw:
        return plate, keys, curves
    return lower(plate, keys, curves, phases if rotate else PHASES)


def lower(plate, keys, curves, phases):
    """Compile a fine phase into a rotated curve and the native four-bit key.

    Only pay for used (curve, remainder) pairs. The returned model can be
    rendered without remembering the authoring resolution.
    """
    if phases not in RESOLUTIONS or curves.shape[1] % phases:
        raise ValueError("unsupported phase resolution")
    if np.any((keys < -1) | (keys >= len(curves)*phases)):
        raise ValueError("key outside dictionary")
    if phases == PHASES:
        return plate, keys, curves
    groups = phases // PHASES
    active = keys >= 0
    curve, shift = np.divmod(keys[active], phases)
    coarse, fine = np.divmod(shift, groups)
    used, bank = np.unique(curve*groups + fine, return_inverse=True)
    offsets = (used % groups) * (curves.shape[1] // phases)
    times = (np.arange(curves.shape[1]) + offsets[:, None]) % curves.shape[1]
    result = np.full(keys.shape, -1, np.int32)
    result[active] = bank * PHASES + coarse
    return plate, result, curves[(used // groups)[:, None], times]


def render(plate, keys, curves):
    out = np.broadcast_to(plate[:, None], (len(plate), T, 3)).copy()
    active = keys >= 0
    out[active] = dictionary(curves, PHASES)[keys[active]]
    return out


def measure(traces, model):
    prediction = render(*model).astype(np.float32)
    source = traces.astype(np.float32)
    mse = ((source - prediction)**2).mean(dtype=float)
    still = ((source - model[0][:, None])**2).mean(dtype=float)
    # Include last-to-first in the motion error and expose it separately.
    residual = source - prediction
    delta = residual - np.roll(residual, 1, axis=1)
    return dict(curves=len(model[2]), tracked=int((model[1] >= 0).sum()),
                rmse=round(math.sqrt(mse), 3),
                gain_pct=round(float(100*(1-mse/still)), 2) if still else None,
                delta_rmse=round(math.sqrt((delta**2).mean(dtype=float)), 3),
                wrap_mae=round(float(abs(prediction[:, 0]-prediction[:, -1]).mean()), 3))


def expand(a):
    grid = a.reshape(*GRID, *a.shape[1:])
    return grid.repeat(SCALE, axis=0).repeat(SCALE, axis=1)


def rgba(rgb):
    return np.pad(rgb.reshape(-1, 3), ((0, 0), (0, 1)), constant_values=255).tobytes()


def layout(plate, keys):
    if keys.ndim != 1 or plate.shape != (len(keys),3) or plate.dtype != np.uint8:
        raise ValueError("one RGB8 colour and key per pixel required")
    if len(keys) == W*H:
        return keys, plate
    return expand(keys).ravel(), expand(plate)


def pack(plate, keys, curves):
    """Wrap the QFP1 words in QFP2 blocks for gaps and short keys."""
    pixels, surface = layout(plate, keys)
    if len(curves) > 6144 or np.any((pixels < -1) | (pixels >= len(curves)*PHASES)):
        raise ValueError("invalid native curve bank")
    groups = np.unique(pixels[pixels >= 0] // 4096)
    header = struct.pack("<4s5I", b"QFP1", W, H, T, len(groups), 0)
    blocks = [(0, header + rgba(surface))]
    clock = np.arange(T)
    steps = (clock % STRIDE)*PHASES + clock//STRIDE
    for group in groups:
        subset = curves[group*256:(group+1)*256]
        offsets = np.flatnonzero((pixels >= group*4096) & (pixels < (group+1)*4096))
        ramps = subset.reshape(-1, PHASES, STRIDE, 3).transpose(2, 0, 1, 3)
        blocks.extend([(0, struct.pack("<3I", len(offsets), len(subset)*PHASES, STRIDE)),
                       (5, np.diff(offsets, prepend=0).astype("<u4").tobytes()),
                       (2, (pixels[offsets] % 4096).astype("<u2").tobytes()),
                       (0, rgba(ramps) + steps.astype("<u4").tobytes())])
    blocks.append((0, bytes(4*T)))
    stream = bytearray(struct.pack("<4sI", b"QFP2", len(blocks)))
    for kind, data in blocks:
        stream.extend(struct.pack("<2I", kind, len(data)//(2 if kind == 2 else 4)))
        stream.extend(data)
    return gzip.compress(stream, compresslevel=6, mtime=0)


def shared(plate, keys, curves, phases):
    """QFP2 kind 6 reuses a stored ramp with a step rotation at decode time."""
    if phases not in RESOLUTIONS or len(curves) > 256 or curves.shape[1:] != (T, 3):
        raise ValueError("invalid shared phase dictionary")
    if np.any((keys < -1) | (keys >= len(curves)*phases)):
        raise ValueError("key outside shared dictionary")
    pixels, surface = layout(plate, keys)
    offsets = np.flatnonzero(pixels >= 0)
    if not len(offsets):
        return pack(plate, keys, curves)
    curve, shift = np.divmod(pixels[offsets], phases)
    coarse, fine = np.divmod(shift, phases//16)
    groups = np.unique(fine)
    clock = np.arange(T)
    steps = (clock % STRIDE)*PHASES + clock//STRIDE
    ramp = rgba(curves.reshape(-1, PHASES, STRIDE, 3).transpose(2, 0, 1, 3))
    count = len(ramp)//4 + T
    out = bytearray(struct.pack("<4sI", b"QFP2", 2+4*len(groups)))
    used = 0

    def block(kind, data, size=None):
        nonlocal used
        words = len(data)//(2 if kind == 2 else 4) if size is None else size
        out.extend(struct.pack("<2I", kind, words))
        out.extend(data)
        used += words

    block(0, struct.pack("<4s5I", b"QFP1", W, H, T, len(groups), 0)+rgba(surface))
    for i, residue in enumerate(groups):
        selected = fine == residue
        addr = offsets[selected]
        block(0, struct.pack("<3I", len(addr), len(curves)*16, STRIDE))
        block(5, np.diff(addr, prepend=0).astype("<u4").tobytes())
        block(2, (curve[selected]*16+coarse[selected]).astype("<u2").tobytes())
        rotation = int(residue)*(T//phases)
        if i == 0:
            source, origin = used, rotation
            block(0, ramp+np.roll(steps, -origin).astype("<u4").tobytes())
        else:
            block(6, struct.pack("<2I", source, rotation-origin), count)
    block(0, bytes(4*T))
    if used > 8388608:
        raise ValueError("shared pack exceeds player capacity")
    return gzip.compress(out, compresslevel=6, mtime=0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--seconds", type=float, required=True)
    parser.add_argument("--curves", type=int, default=16)
    parser.add_argument("--phases", type=int, choices=RESOLUTIONS, default=16)
    parser.add_argument("--shared", action="store_true", help="use QFP2 shared ramp references")
    args = parser.parse_args()
    traces = decode(args.clip, args.seconds)
    raw = fit(traces, args.curves, phases=args.phases, raw=True)
    model = lower(*raw, args.phases)
    blob = shared(*raw, args.phases) if args.shared else pack(*model)
    with args.output.open("xb") as file:
        file.write(blob)
    print(json.dumps(dict(**measure(traces, model), bytes=len(blob))))
