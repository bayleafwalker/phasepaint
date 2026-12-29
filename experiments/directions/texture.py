"""Compile motion from the painting’s own directional texture into a QFP score."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

import numpy as np
from phasegrid import quantize
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE / "longform"))
from paint import W, H, pack, clusters  # noqa: E402

LUMA = np.array([0.299, 0.587, 0.114])
TICKS = 384
PHASES = 16


def analytic_band(lum, mask, wavelength, direction, bandwidth=0.6, spread=0.9):
    """One-sided directional complex band pass, with mask-aware edge fill."""
    soft = ndimage.gaussian_filter(mask.astype(float), wavelength)
    fill = ndimage.gaussian_filter(lum * mask, wavelength) / np.maximum(soft, 1e-3)
    field = np.where(mask, lum, fill)
    field -= ndimage.gaussian_filter(field, wavelength * 2)
    h, w = field.shape
    fy, fx = np.meshgrid(np.fft.fftfreq(h), np.fft.fftfreq(w), indexing="ij")
    radius = np.hypot(fx, fy)
    radius[0, 0] = 1
    d = np.asarray(direction, float)
    d /= np.hypot(*d)
    along = (fx * d[0] + fy * d[1]) / radius
    radial = np.exp(-np.log(radius * wavelength) ** 2 / (2 * bandwidth ** 2))
    angular = np.where(along > 0, np.exp(-np.arccos(np.clip(along, -1, 1)) ** 2 / (2 * spread ** 2)), 0)
    return np.fft.ifft2(np.fft.fft2(field) * 2 * radial * angular)


def inverse_phase_shift(before, after, mask, wavelength, direction,
                        bandwidth=0.6, spread=0.9):
    """Estimate signed displacement from the wrapped phase slope of one band.

    The returned scalar is motion along ``direction`` in pixels. As with any
    single-frequency phase measurement, it is only unambiguous within half a
    wavelength. ``coherence`` reports how consistently the selected pixels
    agree on one phase change; low values mean the estimate is not trustworthy.
    """
    before, after, mask = np.asarray(before), np.asarray(after), np.asarray(mask, bool)
    d = np.asarray(direction, float)
    if before.ndim != 2 or before.shape != after.shape or before.shape != mask.shape:
        raise ValueError("before, after and mask must be matching 2D arrays")
    if not np.isfinite(before).all() or not np.isfinite(after).all():
        raise ValueError("phase inputs must be finite")
    if not np.isfinite(wavelength) or wavelength <= 0:
        raise ValueError("wavelength must be positive and finite")
    if d.shape != (2,) or not np.isfinite(d).all() or np.linalg.norm(d) == 0:
        raise ValueError("direction must be a finite nonzero 2D vector")
    a = analytic_band(before, mask, wavelength, d, bandwidth, spread)
    b = analytic_band(after, mask, wavelength, d, bandwidth, spread)
    valid = ndimage.binary_erosion(mask, iterations=max(1, int(np.ceil(wavelength / 2))))
    weight = np.sqrt(np.abs(a[valid]) * np.abs(b[valid]))
    if not len(weight) or not np.isfinite(weight).all() or weight.sum() <= 1e-12:
        raise ValueError("no energetic interior samples for phase extraction")
    phase_delta = np.angle(b[valid] * np.conj(a[valid]))
    resultant = np.sum(weight * np.exp(1j * phase_delta))
    coherence = float(np.abs(resultant) / weight.sum())
    shift = -float(np.angle(resultant)) * wavelength / (2 * np.pi)
    return {"shift_px": shift, "coherence": coherence, "samples": int(len(weight)),
            "ambiguity_interval_px": [-wavelength / 2, wavelength / 2]}


def selectors(rgb):
    """Masks are full-plate coordinates; cloud selection is intentionally thin at top."""
    r, g, b = rgb.astype(int).transpose(2, 0, 1)
    y = np.arange(H)[:, None]
    water = (g > r + 15) & (b > r + 8) & (g > 52) & (y >= 358) & (y < 720)
    clouds = (b > g + 19) & (r > 122) & (b > 141) & (y < 214)
    return {"water": water, "clouds": clouds}


def compile_track(rgb, mask, wavelengths, direction, bandwidth=0.6, spread=0.9,
                  min_swing=0.025, max_swing=0.52, phase_bins=PHASES, dither=False):
    """Return QFP track, diagnostics, and floating reference fields."""
    if rgb.shape != (H, W, 3) or mask.shape != (H, W):
        raise ValueError(f"expected RGB {W}x{H} plate and matching mask")
    if phase_bins != 16 or not (0 < min_swing <= max_swing <= 1):
        raise ValueError('invalid phase grid or swing')
    if not (np.isfinite(direction).all() and np.linalg.norm(direction)>0 and bandwidth>0 and spread>0):
        raise ValueError('expected finite direction and positive widths')
    if not wavelengths or len(wavelengths)>8 or any(not 0<x<=256 for x in wavelengths):
        raise ValueError("wavelengths must be positive")
    lum = rgb @ LUMA
    bands = [analytic_band(lum, mask, lam, direction, bandwidth, spread) for lam in wavelengths]
    energy = np.stack([ndimage.gaussian_filter(np.abs(z) ** 2, lam / 2) for z, lam in zip(bands, wavelengths)])
    which = energy.argmax(axis=0)
    z = np.choose(which, bands)
    amp, phi, band = np.abs(z), np.angle(z), z.real
    rest = np.maximum(lum - band, 4)
    swing = np.clip(amp / rest, 0, max_swing)
    live = mask & (swing >= min_swing)
    # Build palette trajectories from the source-dependent base colour, texture swing
    # and phase. A key selects one base cluster, swing level and phase bin; native
    # ramp rows carry the 24 poses while a 16-wide phase palette gives 16 phase starts.
    phases = quantize(-phi / (2*np.pi) * phase_bins,phase_bins,dither)
    pos = np.flatnonzero(live)
    if not len(pos):
        raise ValueError("texture selection has no pixels above the animation threshold")
    base = rgb.astype(float) * (rest / np.maximum(lum, 1))[..., None]
    base = np.clip(base, 0, 255).astype(np.uint8)
    colors, centres = clusters(base, 24)
    color = colors.ravel()[pos].astype(int)
    levels = np.clip(np.rint(swing.ravel()[pos] / max_swing * 10), 1, 10).astype(int)
    key_phase = phases.ravel()[pos]
    width = len(centres) * 10 * phase_bins
    keys = ((color * 10 + levels - 1) * phase_bins + key_phase).astype(np.uint16)
    # pack() consumes 24 bank rows, so use the full 384-pose cadence. A phase bin
    # shifts the cosine start; each tint is the corresponding source-derived base.
    ramp = np.empty((24, width, 1, 4), np.uint8)
    for t in range(24):
        theta = 2*np.pi*t/TICKS
        for c, base_rgb in enumerate(centres):
            for level in range(1, 11):
                amplitude = max_swing * level / 10
                for phase in range(phase_bins):
                    wave = np.cos(theta + 2*np.pi*phase/phase_bins)
                    idx = (c*10 + level-1)*phase_bins + phase
                    ramp[t, idx, 0, :3] = np.clip(base_rgb * (1 + amplitude*wave), 0, 255).astype(np.uint8)
                    ramp[t, idx, 0, 3] = 255
    tick = np.arange(TICKS)
    steps = (tick%24*16 + tick//24).astype(np.uint32)
    track = (pos.astype(np.uint32), keys, ramp, steps, TICKS)
    core = ndimage.binary_erosion(mask, iterations=4)
    if not core.any():
        core = mask
    hp = lum - ndimage.gaussian_filter(lum, 2 * min(wavelengths))
    shares = []
    for i in range(len(wavelengths)):
        share = float((bands[i].real[core] ** 2).mean() / max((hp[core] ** 2).mean(), 1e-9)) if core.any() else 0.
        shares.append(round(share, 4))
    info = {"mask_pixels": int(mask.sum()), "animated_pixels": int(live.sum()),
            "wavelengths_px": list(map(float, wavelengths)),
            "share_per_band": [round(float((which[live] == i).mean()), 4) for i in range(len(wavelengths))],
            "highpass_variance_share_per_band": shares,
            "phase_bins": phase_bins, "swing_levels": 10, "core_pixels": int(core.sum()), "animated_share": round(float(live.sum()/max(mask.sum(),1)),4)}
    fields = {"live": live, "phase": phases, "level": levels, "swing": swing, "base": base}
    return track, info, fields


def reference(rgb, track, tick):
    """Reproduce the native bank and within-bank phase lookup for one seek."""
    pos, keys, ramp, steps, duration = track
    phase = int(steps[tick % duration])
    bank, offset = phase >> 4, phase & 15
    address = (keys & 0xfff0) | ((keys + offset) & 15)
    rgba = ramp[bank, address, 0]
    out = rgb.copy().reshape(-1, 3)
    out[pos] = rgba[:, :3]
    return out.reshape(H, W, 3)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("plate", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--report", type=Path)
    ap.add_argument("--region", choices=("water", "clouds"), default="water")
    ap.add_argument("--wavelengths", type=float, nargs="+", default=[7, 14, 28])
    ap.add_argument("--direction", type=float, nargs=2, default=(-0.125, 1.0))
    ap.add_argument("--bandwidth", type=float, default=0.6)
    ap.add_argument("--spread", type=float, default=0.9)
    ap.add_argument("--dither", action="store_true")
    args = ap.parse_args()
    rgb = np.asarray(Image.open(args.plate).convert("RGB"))
    if rgb.shape != (H, W, 3):
        ap.error(f"plate must be {W}x{H}")
    mask = selectors(rgb)[args.region]
    track, report, _ = compile_track(rgb, mask, args.wavelengths, args.direction,
                                     args.bandwidth, args.spread, dither=args.dither)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(pack(rgb, [track]))
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"bytes": args.output.stat().st_size, **report}, indent=2))

if __name__ == "__main__":
    main()
