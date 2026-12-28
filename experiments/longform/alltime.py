"""Exact all-time maxima for finite per-track pixel-change clocks.

The solver stores only one change-count vector per track and bounded chunks while
searching joint periods. It uses generalized CRT residue compatibility; no playback
horizon or floating point time arithmetic is involved.
"""
from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations
import math
from typing import Sequence

import numpy as np

DEFAULT_LIMIT = 4_000_000


@dataclass(frozen=True)
class Maximum:
    changes: int
    tick: int
    period: int


def _sum_at(tables: Sequence[np.ndarray], indices: Sequence[int], ticks: np.ndarray) -> np.ndarray:
    out = np.zeros(ticks.shape, dtype=np.int64)
    for i in indices:
        d = tables[i]
        out += d[ticks % len(d)]
    return out


def _component_max(tables: Sequence[np.ndarray], indices: Sequence[int], limit: int,
                   chunk_size: int) -> Maximum:
    """Solve a gcd-connected component; large components use two exact CRT sides."""
    periods = [len(tables[i]) for i in indices]
    period = math.lcm(*periods)
    if period <= limit:
        best, best_tick = -1, 0
        for start in range(0, period, chunk_size):
            ticks = np.arange(start, min(start + chunk_size, period), dtype=np.int64)
            values = _sum_at(tables, indices, ticks)
            local = int(values.argmax())
            value = int(values[local])
            if value > best:
                best, best_tick = value, start + local
        return Maximum(best, best_tick, period)

    # Find a partition whose two side periods are independently enumerable.
    # Small components are searched exhaustively; larger packs get a bounded
    # deterministic split attempt, and any returned split remains exact.
    n = len(indices)
    partition = None
    if 1 < n <= 20:
        candidates = []
        for size in range(1, n):
            for left_local in combinations(range(n), size):
                if 0 not in left_local:  # each unordered split appears once
                    continue
                left_set = set(left_local)
                right_local = tuple(j for j in range(n) if j not in left_set)
                left = tuple(indices[j] for j in left_local)
                right = tuple(indices[j] for j in right_local)
                lp = math.lcm(*(len(tables[j]) for j in left))
                rp = math.lcm(*(len(tables[j]) for j in right))
                if lp <= limit and rp <= limit:
                    candidates.append((max(lp, rp), lp + rp, left, right, lp, rp))
        if candidates:
            _, _, left, right, lp, rp = min(candidates)
            partition = left, right, lp, rp
    elif n > 20:
        # Bounded deterministic binning for larger packs. Any found split is an
        # exact CRT decomposition; avoid an exponential search on a 64-track pack.
        variants = [tuple(sorted(indices, key=lambda j: len(tables[j]), reverse=reverse))
                    for reverse in (False, True)]
        for order in variants:
            left, right = [], []
            lp = rp = 1
            for j in order:
                p = len(tables[j])
                lnext, rnext = math.lcm(lp, p), math.lcm(rp, p)
                if lnext <= limit and (rnext > limit or lnext <= rnext):
                    left.append(j); lp = lnext
                elif rnext <= limit:
                    right.append(j); rp = rnext
                else:
                    break
            if len(left) + len(right) == n and left and right:
                partition = tuple(left), tuple(right), lp, rp
                break
    if partition is None:
        raise ValueError(f"component period {period} exceeds limit {limit}; no bounded two-side exact split found")

    left, right, lp, rp = partition
    common = math.gcd(lp, rp)
    # For every compatible shared residue, retain its best score and earliest
    # representative. CRT says any pair in that residue class has a joint tick.
    def residue_best(side: tuple[int, ...], side_period: int) -> tuple[np.ndarray, np.ndarray]:
        scores = np.full(common, -1, dtype=np.int64)
        arg = np.zeros(common, dtype=np.int64)
        for start in range(0, side_period, chunk_size):
            ticks = np.arange(start, min(start + chunk_size, side_period), dtype=np.int64)
            values = _sum_at(tables, side, ticks)
            residues = ticks % common
            order = np.lexsort((ticks, -values, residues))
            # Update by ordered residue/value/tick; first is each residue's maximum,
            # and stable tick tie-breaking gives its earliest representative.
            sorted_r = residues[order]
            first = np.r_[True, sorted_r[1:] != sorted_r[:-1]]
            chosen = order[first]
            rr, vv, tt = residues[chosen], values[chosen], ticks[chosen]
            improve = (vv > scores[rr]) | ((vv == scores[rr]) & (tt < arg[rr]))
            scores[rr[improve]], arg[rr[improve]] = vv[improve], tt[improve]
        return scores, arg

    ls, la = residue_best(left, lp)
    rs, ra = residue_best(right, rp)
    totals = ls + rs
    residue = int(totals.argmax())
    a, b = int(la[residue]), int(ra[residue])
    # Generalized CRT, with a in [0,lp), b in [0,rp).
    q = rp // common
    inv = pow(lp // common, -1, q) if q > 1 else 0
    k = (((b - a) // common) * inv) % q
    tick = (a + k * lp) % period
    return Maximum(int(totals[residue]), tick, period)


def all_time_maximum(damage: Sequence[Sequence[int] | np.ndarray], *,
                     limit: int = DEFAULT_LIMIT, chunk_size: int = 262_144) -> Maximum:
    """Return the exact maximum sum and a nonnegative tick attaining it.

    ``damage[i][r]`` is the number of pixels changed by track ``i`` at tick
    ``r`` modulo that track's period. Tracks are additive when their owned pixels
    are disjoint. Clocks joined by any shared prime factor are solved together.
    """
    if len(damage)==0:
        return Maximum(0, 0, 1)
    if limit < 1 or chunk_size < 1:
        raise ValueError("limit and chunk_size must be positive")
    if len(damage)>64 or any(np.asarray(d).dtype.kind not in 'ui' for d in damage):
        raise ValueError("expected at most 64 integer tables")
    tables = tuple(np.asarray(d, dtype=np.int64) for d in damage)
    if any(d.ndim != 1 or len(d) == 0 or np.any(d < 0) for d in tables):
        raise ValueError("each clock must be a nonempty vector of nonnegative counts")
    if sum(int(d.max()) for d in tables) > np.iinfo(np.int64).max:
        raise ValueError("counts exceed int64")
    # Connected components in the graph of non-coprime periods.
    remaining = set(range(len(tables)))
    components = []
    while remaining:
        component = {remaining.pop()}
        grew = True
        while grew:
            grew = False
            for i in tuple(remaining):
                if any(math.gcd(len(tables[i]), len(tables[j])) > 1 for j in component):
                    component.add(i)
                    remaining.remove(i)
                    grew = True
        components.append(tuple(sorted(component)))

    parts = [_component_max(tables, c, limit, chunk_size) for c in components]
    joint = math.lcm(*(p.period for p in parts))
    tick, modulus, total = 0, 1, 0
    for part in parts:
        m, r = part.period, part.tick
        g = math.gcd(modulus, m)
        if (r - tick) % g:
            raise AssertionError("coprime clock components produced incompatible residues")
        q = m // g
        inv = pow(modulus // g, -1, q) if q > 1 else 0
        k = (((r - tick) // g) * inv) % q
        tick = (tick + k * modulus) % (modulus * q)
        modulus *= q
        total += part.changes
    return Maximum(total, tick % joint, joint)


def study(player: str) -> dict:
    """Rebuild the shipped long-form pack and witness its exact change maximum natively."""
    import hashlib
    import json
    import os
    import subprocess
    import tempfile
    from pathlib import Path

    from scipy import ndimage
    import paint

    root = Path(__file__).resolve().parents[2]
    rgb = paint.read(root / "demo.png", "RGB")
    mask = paint.cove(rgb)
    tracks = list(paint.edge_tracks(rgb, mask))
    free = ~ndimage.binary_dilation(mask, iterations=1)
    tracks.extend(paint.lights(rgb, free, paint.DURATIONS))
    payload = paint.pack(rgb, tracks)
    shipped = (root / "experiments/longform/demo.qfp.gz").read_bytes()
    same = hashlib.sha256(payload).digest() == hashlib.sha256(shipped).digest()
    flat = rgb.reshape(-1, 3).astype(np.int64)
    owner = np.full(len(flat), -1, dtype=np.int16)
    for i, track in enumerate(tracks):
        owner[track[0]] = i

    damage, luminance, rewrites = [], [], []
    pair_chunks = 4096
    seen = np.zeros(len(flat), dtype=np.bool_)
    for i, track in enumerate(tracks):
        pos, keys, ramp, steps, duration = track
        mine = owner[pos] == i
        positions = pos[mine]
        track_keys = keys[mine]
        overlaps = bool(seen[pos].any())
        seen[pos] = True
        ticks = np.arange(duration, dtype=np.int64)
        step = ticks * 384 // duration
        previous = np.roll(step, 1)
        phase = steps[step]
        prior_phase = np.roll(phase, 1)
        rewrites.append(np.where((phase != prior_phase) | overlaps, len(pos), 0).astype(np.int64))
        pairs, pair_inverse = np.unique(np.stack((previous, step), axis=1), axis=0, return_inverse=True)
        pair_counts = np.zeros((len(pairs), 2), dtype=np.int64)
        for start in range(0, len(positions), pair_chunks):
            end = min(start + pair_chunks, len(positions))
            chunk_pos, chunk_keys = positions[start:end], track_keys[start:end]
            for j, (a, b) in enumerate(pairs):
                before = _pose(flat, chunk_pos, chunk_keys, ramp, int(steps[a]))
                after = _pose(flat, chunk_pos, chunk_keys, ramp, int(steps[b]))
                different = np.any(before != after, axis=1)
                lb = before[:, 0]*299 + before[:, 1]*587 + before[:, 2]*114
                la = after[:, 0]*299 + after[:, 1]*587 + after[:, 2]*114
                pair_counts[j, 0] += int(different.sum())
                pair_counts[j, 1] += int((np.abs(la-lb) >= 8000).sum())
        changed = pair_counts[pair_inverse, 0]
        bright = pair_counts[pair_inverse, 1]
        damage.append(changed)
        luminance.append(bright)

    maximum = all_time_maximum(damage)
    rewrite_maximum = all_time_maximum(rewrites)
    luminance_maximum = all_time_maximum(luminance)
    at_max = sum(int(d[maximum.tick % len(d)]) for d in damage)
    first_ticks = np.arange(1, 385, dtype=np.int64)
    opening = sum(d[first_ticks % len(d)] for d in damage)
    opening_tick = int(opening.argmax()) + 1
    check_ticks = sorted(set((1, 97, 912, 2700, 43200, 22651945407000, maximum.tick, opening_tick)))

    with tempfile.TemporaryDirectory() as temp:
        Path(temp, "demo.qfp.gz").write_bytes(shipped)

        def frame(t: int) -> np.ndarray:
            raw = subprocess.check_output([player, "--seek", "demo", str(t)],
                env={**os.environ, "PP_PACK_DIR": temp}, timeout=60)
            return np.frombuffer(raw, np.uint8).reshape(-1, 4)

        def native_count(t: int) -> int:
            prior = (t - 1) % maximum.period
            return int((frame(t) != frame(prior)).any(axis=1).sum())

        native = {str(t): native_count(t) for t in check_ticks}
        result = subprocess.run([player, "--check", "demo", str(maximum.tick or maximum.period)],
                                env={**os.environ,"PP_PACK_DIR":temp}, capture_output=True,
                                text=True, timeout=60, check=True)
        # Reaching the physical grid size proves there is no larger tile union.
        if result.stderr.strip() != f"changed {maximum.changes} tiles 1620":
            raise AssertionError(f"unverified full-grid witness: {result.stderr}")
    predicted = {str(t): sum(int(d[t % len(d)]) for d in damage) for t in check_ticks}
    if not same:
        raise AssertionError("rebuilt long-form pack differs from shipped pack")
    if native != predicted:
        raise AssertionError(f"native pixel-change counts disagree: {native} != {predicted}")
    return {
        "rebuilt_pack_equals_shipped": same,
        "tracks": len(tracks),
        "max_scheduled_tiles": 1620,
        "periods": [len(d) for d in damage],
        "joint_period_ticks": maximum.period,
        "joint_period_years": round(maximum.period / 12 / 86400 / 365.25, 1),
        "max_changed_pixels_all_time": maximum.changes,
        "witness_tick": maximum.tick,
        "arithmetic_at_witness": at_max,
        "max_track_rewrite_addresses_per_tick": rewrite_maximum.changes,
        "track_rewrite_witness_tick": rewrite_maximum.tick,
        "max_large_luminance_changes_per_tick": luminance_maximum.changes,
        "large_luminance_witness_tick": luminance_maximum.tick,
        "large_luminance_threshold_luma_x1000": 8000,
        "native_changed_pixels": native,
        "predicted_changed_pixels": predicted,
        "first_384_ticks_max": int(opening.max()),
        "first_384_ticks_witness": opening_tick,
    }


def _pose(flat: np.ndarray, pos: np.ndarray, keys: np.ndarray, ramp: np.ndarray, step: int) -> np.ndarray:
    """One stored RGB pose for a bounded slice of a track."""
    if ramp.ndim == 4:
        banks = ramp.reshape(24, -1, 4)
        k = (keys & ~15) + ((keys + (step % 16)) & 15)
        rgba = banks[step // 16, k % banks.shape[1]]
    else:
        table = ramp.reshape(-1, 4)
        k = (keys & ~15) + ((keys + step) & 15)
        rgba = table[k % len(table)]
    alpha = rgba[:, 3:4].astype(np.int64)
    return (rgba[:, :3].astype(np.int64) * alpha + flat[pos] * (255-alpha) + 127) // 255


if __name__ == "__main__":
    import json
    import sys
    if len(sys.argv) != 2:
        raise SystemExit("usage: alltime.py PLAYER")
    print(json.dumps(study(sys.argv[1]), indent=1))
