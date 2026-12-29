"""Carry a fitted contact's RGB residual to moving highlights on the same clock."""

import numpy as np

from falls_follow import links


def highlights(capture, route, cells, eligible, fixed, mask):
    """Emit endpoints only in the same moving interior, away from clock cuts."""
    interior = eligible.copy()
    interior.flat[list(fixed) + cells.tolist()] = False
    interior &= mask > 0
    clip = capture.reshape(len(capture), -1, 3)
    mean = clip.mean((0, 2))
    for t, i, u, dest in links(capture, route, cells, eligible):
        bright = clip[route[u], dest].mean(1) >= mean[dest] + 6
        keep = interior.ravel()[dest] & bright
        if keep.any():
            yield t[keep], cells[i[keep]], u[keep], dest[keep]


def carry(capture, route, cells, eligible, base, layer, follow, fixed):
    pairs = list(highlights(capture, route, cells, eligible, fixed, follow.mask))
    if not pairs:
        return {"matches": 0, "guided": 0, "changed": 0}
    t, origin, u, dest = (np.concatenate(a) for a in zip(*pairs))
    colors, labels = layer
    grid = labels.reshape(len(route), -1)
    clip = capture.reshape(len(capture), -1, 3)
    paper = base.reshape(-1, 3)

    def decode(keys, ids):
        return np.where(
            keys[..., None] > 0, colors[keys.astype(int) - 1], paper[ids]
        ).astype(float)

    # Incoming paths may meet from opposite times. Solve each pose/site once.
    error = decode(grid[t, origin], origin) - clip[route[t], origin]
    keys, group, counts = np.unique(
        u * grid.shape[1] + dest, return_inverse=True, return_counts=True
    )
    time, sites = np.divmod(keys, grid.shape[1])
    sums = np.zeros((len(keys), 3))
    np.add.at(sums, group, error)
    reference = clip[route[time], sites].astype(float)
    target = reference + sums / counts[:, None]
    weight = counts * follow.strength * 0.04 * follow.mask.ravel()[sites] / 255
    chosen = grid[time, sites].copy()
    old = decode(chosen, sites)

    def cost(rgb):
        local = np.square(rgb - reference).sum(-1)
        advected = np.square(rgb - target).sum(-1)
        return local, advected, local + weight * advected

    prior, motion, best = cost(old)
    # Stream over the ink table to keep memory independent of palette size.
    for index in range(len(colors) + 1):
        local, advected, score = cost(colors[index - 1] if index else paper[sites])
        pick = (score < best) & (advected < motion) & (local <= prior + 64)
        best[pick] = score[pick]
        chosen[pick] = index

    ids, column = np.unique(sites, return_inverse=True)
    before = grid[:, ids]
    after = before.copy()
    after[time, column] = chosen

    def deltas(values):
        rgb = decode(values, ids)
        diff = rgb - np.roll(rgb, 1, axis=0)
        return diff, np.square(diff).sum((0, 2)), (diff != 0).any(2).sum(0)

    a, e, n = deltas(before)
    b, power, events = deltas(after)
    bad = (
        (power < 0.55**2 * e)
        | (power > 1.2**2 * e)
        | (events < 0.8 * n)
        | ((a * b).sum((0, 2)) < 0.55 * np.sqrt(power * e))
    )
    after[:, bad] = before[:, bad]
    # Same parity sites never share a side. Commit the first parity before
    # measuring the second so two adjacent changes cannot hide a new edge.
    # Roll back a whole site to preserve its checked cyclic motion.
    width = eligible.shape[1]
    y, x = np.divmod(sites, width)
    neighbours = sites[:, None] + [-width, -1, 1, width]
    valid = eligible.ravel()[neighbours]
    proposed = decode(after[time, column], sites)
    restored = 0
    for parity in (0, 1):
        active = ((y + x) % 2 == parity) & (after[time, column] != before[time, column])
        adjacent = decode(grid[time[:, None], neighbours], neighbours)
        delta = adjacent - clip[route[time, None], neighbours]

        def contrast(rgb, delta=delta):
            return (np.square((rgb - reference)[:, None] - delta).sum(2) * valid).sum(1)

        excess = contrast(proposed) - contrast(old)
        rejected = np.bincount(column, weights=active * excess, minlength=len(ids)) > 0
        restored += int(rejected.sum())
        after[:, rejected] = before[:, rejected]
        grid[time[active], sites[active]] = after[time[active], column[active]]
    guided = np.zeros_like(after, dtype=bool)
    guided[time, column] = True
    follow.record(ids, guided, after != before)
    grid[:, ids] = after
    new = decode(grid[time, sites], sites)

    def rmse(rgb):
        return float(np.sqrt(np.square((rgb - reference)[group] - error).mean()))

    return {
        "matches": len(t),
        "guided": len(keys),
        "changed": int((after != before).sum()),
        "locations": int((after != before).any(0).sum()),
        "edgeRestored": restored,
        "restored": int(bad.sum()),
        "before": rmse(old),
        "after": rmse(new),
    }
