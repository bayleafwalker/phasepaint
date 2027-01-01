"""Repair exceptional independent-clock borders after palette fitting."""

import numpy as np

from falls_review import interfaces


class Edge:
    def __init__(self, base, layer, cells, locked):
        colors, labels = layer
        self.labels = labels.reshape(len(labels), -1)
        self.cells, self.inverse, self.degree = np.unique(
            cells, return_inverse=True, return_counts=True
        )
        self.inverse = self.inverse.ravel()
        self.editable = self.labels[:, self.cells].any(0) & ~locked[self.cells]
        self.palette = np.empty((len(self.cells), 1 + len(colors), 3), dtype=float)
        self.palette[:, 0] = base.reshape(-1, 3)[self.cells]
        self.palette[:, 1:] = colors
        self.rgb = self.palette[np.arange(len(self.cells)), self.labels[:, self.cells]]
        self.start = self.rgb.copy()

    def terms(self):
        return self.rgb[:, self.inverse].reshape(len(self.rgb), -1)

    def alternative(self, pose, other, cost, cap):
        """One pose shares colours with all opposite phases. Test them together."""
        excess = cost - cap
        if not (excess > 0).any():
            return None
        before = self.rgb[pose]
        diff = self.palette - before[:, None]
        # Expand |new-b|²-|old-b|². Sum incident edges for a cell that
        # touches more than one opposite pixel, including around corners.
        first = (self.palette**2 - before[:, None] ** 2).sum(-1) * self.degree[:, None]
        neighbours = np.zeros((len(other.rgb), len(self.cells), 3))
        np.add.at(neighbours, (slice(None), self.inverse), other.rgb[:, other.inverse])
        delta = first[..., None] - 2 * np.einsum("ckd,mcd->ckm", diff, neighbours)
        # Decrease the total overrun, charging a small cost for damage to the
        # initial palette fit. A candidate may never raise this pose's maximum.
        gain = np.maximum(0, excess).sum() - np.maximum(0, excess + delta).sum(-1)
        movement = np.square(self.palette - self.start[pose, :, None]).sum(-1)
        penalty = movement - np.square(before - self.start[pose]).sum(-1)[:, None]
        score = gain / (1 + np.maximum(0, penalty) / 2000)
        score[(cost + delta).max(-1) > cost.max()] = 0
        score[~self.editable] = 0
        cell, key = np.unravel_index(score.argmax(), score.shape)
        if score[cell, key] <= 0:
            return None
        return float(score[cell, key]), cell, key, delta[cell, key]

    def assign(self, pose, cell, key):
        self.rgb[pose, cell] = self.palette[cell, key]
        self.labels[pose, self.cells[cell]] = key


def limit_edges(source, regions, base, layers, margins=None, camera=None):
    """Minimise excessive contrast over the full Cartesian pose product."""
    camera = source if camera is None else camera
    signals = camera.reshape(len(camera), -1, 3)
    borders = list(interfaces(source, regions))
    hits = np.zeros(base.shape[0] * base.shape[1], int)
    for _, _, p, q in borders:
        hits[np.unique(np.r_[p, q])] += 1
    # Leave triple junctions unchanged so solving one border cannot spoil another.
    locked = hits > 1
    result = []
    for i, j, p, q in borders:
        a, b = Edge(base, layers[i], p, locked), Edge(base, layers[j], q, locked)
        u, v = a.terms(), b.terms()
        energy = (u * u).sum(1)[:, None] + (v * v).sum(1) - 2 * u @ v.T
        cap = np.square(signals[:, p].astype(float) - signals[:, q]).sum((1, 2)).max()
        if margins is not None:
            # For a painted island spanning several nominal cuts use the strongest margin.
            cap *= (1 - max(margins[i:j]) / 100) ** 2
        original = float(energy.max())
        allowed = np.ones(energy.shape, bool)
        max_updates = min(1024, 4 * (len(u) + len(v)))
        for _ in range(max_updates):
            live = np.where(allowed, energy, -1)
            x, y = np.unravel_index(live.argmax(), live.shape)
            if live[x, y] <= cap:
                break
            left = a.alternative(x, b, energy[x], cap)
            right = b.alternative(y, a, energy[:, y], cap)
            if left and (not right or left[0] >= right[0]):
                a.assign(x, *left[1:3])
                energy[x] += left[3]
            elif right:
                b.assign(y, *right[1:3])
                energy[:, y] += right[3]
            else:
                allowed[x, y] = False

        count = len(p)

        def rms(x, count=count):
            return round(float(np.sqrt(x / (3 * count))), 3)

        result.append(
            {
                "initial": rms(original),
                "target": rms(cap),
                "final": rms(energy.max()),
                "edits": sum(
                    int((edge.rgb != edge.start).any(-1).sum()) for edge in (a, b)
                ),
            }
        )
    return result
