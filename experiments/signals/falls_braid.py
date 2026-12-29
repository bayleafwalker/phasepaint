"""Find independent closed walks through disjoint captured passages."""

import numpy as np
from scipy.ndimage import gaussian_filter


def passages(first, last, minimum, limit):
    """Half-open intervals, with a genuine camera sample on both sides."""
    max_count = min(limit, last - first)
    if max_count < minimum:
        raise ValueError("not enough material on each side of the primary passage")
    # Keep search bounded on long shots. Include both ends exactly.
    starts = np.unique(
        np.linspace(first, last - minimum, min(last - minimum + 1, 24), dtype=int)
    )
    return np.array(
        [
            (a, a + n)
            for a in starts
            for n in np.unique(
                np.linspace(
                    minimum,
                    min(last - a, max_count),
                    min(20, min(last - a, max_count) - minimum + 1),
                    dtype=int,
                )
            )
        ]
    )


def braid(clip, regions, at, primary):
    """A primary passage and two disjoint handles in either order per current."""
    lengths, paths, report = [], [], []
    for i, size in enumerate(primary):
        minimum = max(4, size * 3 // 4)
        limit = min(size + size // 8, (384 - size) // 2)
        left = passages(1, at, minimum, limit)
        right = passages(at + size, len(clip) - 1, minimum, limit)
        indices = np.flatnonzero(regions == i)
        x = clip.reshape(len(clip), -1, 3)[:, indices].mean(-1, dtype=np.float32)
        active = x.var(0) > 25
        if not active.any():
            raise ValueError("no moving signal for braid")
        x = x[:, active]
        # All pairwise squared distances. Real adjacent motion supplies the
        # target scale for a jump, including at the closure of the painting.
        product = x @ x.T
        diag = np.diag(product)
        d = np.maximum(0, (diag[:, None] + diag - 2 * product) / x.shape[1])
        np.fill_diagonal(d, 0)
        typical = np.median(np.diag(d, 1))
        if typical <= 0 or np.max(np.diag(d, 1)) > 16 * typical:
            raise ValueError("possible cut or prolonged hold in braid")

        def join(end, start, d=d, typical=typical):
            mismatch = d[end, start] + d[end - 1, start - 1]
            jump = abs(d[end - 1, start] - typical)
            return (mismatch + 3 * jump) / typical

        candidates = []
        for a, b in [(left, right), (right, left)]:
            # One score per pair. Penalise the worst join as well as the sum.
            u = join(at + size, a[:, 0, None])
            v = join(a[:, 1, None], b[:, 0])
            w = join(b[:, 1], at)
            length = size + (a[:, 1] - a[:, 0])[:, None] + b[:, 1] - b[:, 0]
            cost = (
                u
                + v
                + w
                + np.maximum(np.maximum(u, v), w)
                + 0.035 * (3 * size - length)
            )
            if lengths:
                cost[np.isin(length, lengths)] = np.inf
            l, r = np.unravel_index(cost.argmin(), cost.shape)
            candidates.append((float(cost[l, r]), a[l], b[r]))
        best, a, b = min(candidates, key=lambda v: v[0])
        if not np.isfinite(best):
            raise ValueError("insufficient distinct passage lengths")
        spans = [[at, at + size], a.tolist(), b.tolist()]
        path = np.concatenate([np.arange(lo, hi) for lo, hi in spans])
        if len(np.unique(path)) != len(path) or len(path) > 384:
            raise ValueError("invalid route")
        report.append({"spans": spans, "cost": round(best, 5)})
        lengths.append(len(path))
        paths.append(path)
    return paths, report


def crest(base, labels, colors, mask, hz, path):
    """Four-second recurrence in a fixed source mask after a soft luma filter."""
    y, x = np.nonzero(mask)
    area = np.s_[y.min() : y.max() + 1, x.min() : x.max() + 1]
    ids = labels[(slice(None), *area)]
    frames = np.broadcast_to(base[area], (*ids.shape, 3)).copy()
    moving = ids > 0
    frames[moving] = colors[ids[moving] - 1]
    luma = frames.astype(np.float32) @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    luma = gaussian_filter(luma, (0, 1.15, 1.15))[:, mask[area]]

    def rms(delta):
        return round(float(np.sqrt(np.square(delta).mean(dtype=np.float64))), 3)

    lags = range(max(1, 4 * hz - 2), 4 * hz + 4)
    distances = [rms(luma - np.roll(luma, lag, 0)) for lag in lags]
    rgb = frames[:, mask[area]].astype(np.float32)
    changes = rgb - np.roll(rgb, 1, 0)
    # Report only non-contiguous transitions, including a discontinuous wrap.
    cuts = (
        [0] if path is None else np.flatnonzero(path != np.roll(path, 1) + 1).tolist()
    )
    return {
        "fromLag": lags.start,
        "lagRMS": distances,
        "fourSecondRMS": distances[4 * hz - lags.start],
        "minimumRMS": min(distances),
        "ordinaryLuma": rms(np.diff(luma, axis=0)),
        "joins": [{"tick": t, "rgbRMS": rms(changes[t])} for t in cuts],
    }
