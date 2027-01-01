"""Palette, clock and seam checks independent of native file layout."""

import math

import numpy as np
from scipy.spatial import cKDTree


def materialize(base, layers):
    names = np.full(base.shape[:2], -1, dtype=np.int8)
    streams = []
    for i, (colors, ids) in enumerate(layers):
        area = ids.any(0)
        if not area.any() or (names[area] >= 0).any():
            raise ValueError("empty or overlapping streams")
        names[area] = i
        pixels = np.broadcast_to(base[area], (len(ids), area.sum(), 3)).copy()
        keys = ids[:, area]
        pixels[keys > 0] = colors[keys[keys > 0] - 1]
        streams.append(pixels)
    return names, streams


def palette_reference(source, palette):
    # Reconstruct the nearest indexed source exactly, independently of any spatial
    # assignment, hold, clock, stream identity or span cost in the delivery.
    if len(palette) > 256 or palette.dtype != np.uint8:
        raise ValueError("expected an 8-bit RGB index")
    tree = cKDTree(palette)
    data = np.empty_like(source)
    for start in range(0, len(source), 16):
        pixels = np.ascontiguousarray(source[start : start + 16]).reshape(-1, 3)
        packed = (
            pixels[:, 0].astype(np.uint32) * 65536
            + pixels[:, 1].astype(np.uint32) * 256
            + pixels[:, 2]
        )
        rgb, reverse = np.unique(packed, return_inverse=True)
        words = ((rgb[:, None] >> np.array([16, 8, 0], np.uint32)) & 255).astype(
            np.uint8
        )
        keys = tree.query(words)[1].astype(np.uint8)
        out = data[start : start + 16]
        out[:] = palette[keys[reverse]].reshape(out.shape)
    return data


def interfaces(source, regions):
    # Each stream owns a winding region including its static borders. Include
    # horizontal and vertical interfaces touching at least one source endpoint with temporal RMS above 5.
    h, w = regions.shape
    grid = np.arange(h * w).reshape(h, w)
    a = np.r_[grid[:-1].ravel(), grid[:, :-1].ravel()]
    b = np.r_[grid[1:].ravel(), grid[:, 1:].ravel()]
    owners = regions.ravel()
    changes = (source.var(0).mean(-1) > 25).ravel()
    seam = (owners[a] != owners[b]) & (changes[a] | changes[b])
    a, b = a[seam], b[seam]
    left = np.where(owners[a] < owners[b], a, b)
    right = np.where(owners[a] < owners[b], b, a)
    pairs = sorted(set(zip(owners[left].tolist(), owners[right].tolist())))

    for i, j in pairs:
        use = (owners[left] == i) & (owners[right] == j)
        yield i, j, left[use], right[use]


def crossings(source, regions, base, layers, camera=None):
    def sample(i, indices):
        colors, ids = layers[i]
        values = ids.reshape(len(ids), -1)[:, indices]
        return np.where(
            values[..., None] > 0,
            colors[values.astype(int) - 1],
            base.reshape(-1, 3)[indices],
        ).astype(float)

    camera = source if camera is None else camera
    ref = camera.reshape(len(camera), -1, 3)
    results = []
    for i, j, p, q in interfaces(source, regions):
        first, second = sample(i, p), sample(j, q)
        n, m = len(first), len(second)
        u, v = first.reshape(n, -1), second.reshape(m, -1)
        error = ((u * u).sum(1)[:, None] + (v * v).sum(1) - 2 * u @ v.T) / u.shape[1]
        ticks = np.arange(math.lcm(n, m))
        possible = error[ticks % n, ticks % m]
        source_energy = np.square(ref[:, p].astype(float) - ref[:, q]).mean(axis=(1, 2))

        def rms(x):
            return round(float(np.sqrt(x)), 3)

        results.append(
            {
                "streams": [i + 1, j + 1],
                "edges": len(p),
                "reachable": len(ticks),
                "allPairs": n * m,
                "allPeak": rms(error.max()),
                "allPeakPoses": [
                    int(v) for v in np.unravel_index(error.argmax(), error.shape)
                ],
                "aboveSourcePeak": int((error > source_energy.max()).sum()),
                "source": rms(source_energy.mean()),
                "sourcePeak": rms(source_energy.max()),
                "mean": rms(possible.mean()),
                "peak": rms(possible.max()),
                "peakTick": int(possible.argmax()),
            }
        )
    return results


def recurrence(streams, hz):
    """Exact mean squared frame difference at lag L over all starting times.

    Disjoint ownership makes squared differences additive even for clocks
    with common factors. A cyclic autocorrelation gives every local lag.
    """
    periods = [len(v) for v in streams]
    total = sum(v.shape[1] for v in streams)
    costs = []
    for v in streams:
        n = len(v)
        spectrum = np.fft.rfft(v.astype(float), axis=0)
        corr = np.fft.irfft(np.square(abs(spectrum)).sum(axis=(1, 2)), n=n)
        cost = np.maximum(0, (corr[0] - corr) * 2 / (n * 3 * total))
        cost[0] = 0
        costs.append(cost)
    # A finite search keeps even multi-year paintings cheap to inspect.
    end = min(math.lcm(*periods), hz * 3600)
    closest = math.inf
    at = None
    local = max(1, min(periods) // 2)
    for start in range(local, end, 32768):
        delays = np.arange(start, min(start + 32768, end))
        errors = sum(cost[delays % len(cost)] for cost in costs)
        idx = errors.argmin()
        if errors[idx] < closest:
            closest = errors[idx]
            at = int(delays[idx])
    return {
        "paintedPixels": total,
        "fromTick": local,
        "untilExclusive": end,
        "closestTick": at,
        "closestRMS": round(math.sqrt(closest), 3),
        "neighbourRMS": round(math.sqrt(sum(c[1] for c in costs)), 3),
        "randomLagRMS": round(math.sqrt(sum(c.mean() for c in costs)), 3),
    }
