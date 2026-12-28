"""Abrupt luminance reversal diagnostic for the long-form study.

This narrow diagnostic uses direct successive sRGB relative-luminance changes in
rolling 12-tick windows. It does not assess red flashes or slow changes and is
not a WCAG or medical certification.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

INTERVAL_TICKS = 12
SWING = 0.1
DARKER_LIMIT = 0.8
PAIR_LIMIT = 3


def relative_luminance(rgb: np.ndarray) -> np.ndarray:
    """sRGB relative luminance in [0, 1]."""
    encoded = np.asarray(rgb, dtype=np.float32) / np.float32(255.0)
    linear = np.where(encoded <= 0.04045, encoded / 12.92,
                      ((encoded + 0.055) / 1.055) ** 2.4)
    return (0.2126 * linear[..., 0] + 0.7152 * linear[..., 1] +
            0.0722 * linear[..., 2]).astype(np.float32)


def rolling_opposing_counts(luminance: np.ndarray, interval_ticks: int = INTERVAL_TICKS) -> np.ndarray:
    """Per-pixel max opposing-pair count in any cyclic ``interval_ticks`` frames.

    A pair uses two consecutive direct differences. Both magnitudes must reach
    0.1, their signs must oppose, and the darkest of the three states must be
    below 0.8. N frames contain N-2 possible pair starts.
    """
    values = np.asarray(luminance, dtype=np.float32)
    if values.ndim != 2 or not 1 <= interval_ticks <= len(values):
        raise ValueError("expected a (ticks, pixels) array and interval within its period")
    first = np.roll(values, -1, axis=0) - values
    second = np.roll(values, -2, axis=0) - np.roll(values, -1, axis=0)
    low = np.minimum(np.minimum(values, np.roll(values, -1, axis=0)),
                     np.roll(values, -2, axis=0))
    events = ((first * second < 0) & (np.abs(first) >= SWING) &
              (np.abs(second) >= SWING) & (low < DARKER_LIMIT)).astype(np.int16)
    span = interval_ticks - 2
    if span <= 0:
        return np.zeros(values.shape[1], dtype=np.int16)
    doubled = np.concatenate((events, events[:span-1]), axis=0)
    prefix = np.concatenate((np.zeros((1, values.shape[1]), dtype=np.int32),
                             np.cumsum(doubled, axis=0, dtype=np.int32)), axis=0)
    windows = prefix[span:span + len(values)] - prefix[:len(values)]
    return windows.max(axis=0).astype(np.int16)


def _pose(flat: np.ndarray, pos: np.ndarray, keys: np.ndarray,
          ramp: np.ndarray, phase: int) -> np.ndarray:
    if ramp.ndim == 4:
        banks = ramp.reshape(24, -1, 4)
        key = (keys & ~15) + ((keys + phase) & 15)
        rgba = banks[phase // 16, key % banks.shape[1]]
    else:
        table = ramp.reshape(-1, 4)
        key = (keys & ~15) + ((keys + phase) & 15)
        rgba = table[key % len(table)]
    alpha = rgba[:, 3:4].astype(np.int64)
    return (rgba[:, :3].astype(np.int64) * alpha + flat[pos] * (255-alpha) + 127) // 255


def affected_pixels_for_track(rgb: np.ndarray, track: tuple, *, chunk_size: int = 4096) -> int:
    """Count track pixels exceeding three qualifying pairs in some 12-tick window."""
    flat = rgb.reshape(-1, 3).astype(np.int64)
    pos, keys, ramp, steps, duration = track
    # 384 sampled poses cannot change on adjacent ticks once the period is >=768.
    if duration >= 768 or len(pos) == 0:
        return 0
    clock_phases = steps[np.arange(duration, dtype=np.int64) * 384 // duration]
    phases = np.unique(clock_phases)
    affected = 0
    for start in range(0, len(pos), chunk_size):
        end = min(start + chunk_size, len(pos))
        chunk_pos, chunk_keys = pos[start:end], keys[start:end]
        pose_luma = np.empty((len(phases), end-start), dtype=np.float32)
        for i, phase in enumerate(phases):
            pose_luma[i] = relative_luminance(_pose(flat, chunk_pos, chunk_keys, ramp, int(phase)))
        clock_luma = pose_luma[np.searchsorted(phases, clock_phases)]
        per_pixel = rolling_opposing_counts(clock_luma)
        affected += int((per_pixel > PAIR_LIMIT).sum())
    return affected


def study() -> dict:
    from scipy import ndimage
    import paint

    root = Path(__file__).resolve().parents[2]
    rgb = paint.read(root / "demo.png", "RGB")
    mask = paint.cove(rgb)
    tracks = list(paint.edge_tracks(rgb, mask))
    free = ~ndimage.binary_dilation(mask, iterations=1)
    tracks.extend(paint.lights(rgb, free, paint.DURATIONS))
    rebuilt = paint.pack(rgb, tracks)
    shipped = (root / "experiments/longform/demo.qfp.gz").read_bytes()
    same = hashlib.sha256(rebuilt).digest() == hashlib.sha256(shipped).digest()
    if not same:
        raise AssertionError("rebuilt long-form pack differs from shipped pack")

    per_clock = [affected_pixels_for_track(rgb, track) for track in tracks]
    incidences = sum(per_clock)
    canvas = paint.W * paint.H
    upper = min(canvas, incidences)
    return {
        "diagnostic": "abrupt luminance reversal only",
        "rebuilt_pack_equals_shipped": same,
        "tracks": len(tracks),
        "per_clock_affected_pixels": per_clock,
        "rolling_interval_ticks": INTERVAL_TICKS,
        "opposing_pair_threshold": PAIR_LIMIT,
        "minimum_each_direct_swing": SWING,
        "darker_state_limit_exclusive": DARKER_LIMIT,
        "affected_pixel_track_incidences_sum": incidences,
        "canvas_area_upper_bound_pixels": upper,
        "canvas_area_upper_bound_percent": round(100 * upper / canvas, 6),
        "red_flash_assessed": False,
        "slow_changes_assessed": False,
        "safety_or_wcag_certification": False,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inject", action="store_true",
                        help="require the synthetic rapid-toggle fixture to cross the diagnostic threshold")
    args = parser.parse_args()
    if args.inject:
        fixture = np.array([0.45, 0.65] * 6, dtype=np.float32)[:, None]
        count = int(rolling_opposing_counts(fixture)[0])
        if count <= PAIR_LIMIT:
            raise AssertionError("synthetic rapid-toggle fixture escaped the abrupt diagnostic")
        raise SystemExit(f"forced synthetic diagnostic failure: {count} opposing pairs exceed {PAIR_LIMIT}")
    print(json.dumps(study(), indent=1))


if __name__ == "__main__":
    main()
