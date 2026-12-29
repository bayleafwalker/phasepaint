"""Optimise independently timed pixels at winding ownership boundaries."""

import subprocess
from pathlib import Path

import numpy as np
from falls_review import interfaces
from reel import check


def grades(rgb):
    """Grade a bounded batch through the same Blood function used for playback."""
    unique, ids = np.unique(rgb, axis=0, return_inverse=True)
    js = """
    const fs=require('node:fs')
    const {ink}=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
    const input=fs.readFileSync(0),out=Buffer.alloc(input.length*1024)
    for(let i=0;i<input.length;i+=3){
      const c=input.readUIntLE(i,3)|0xff000000
      for(let j=0;j<1024;j++)out.writeUIntLE(ink(c,j)&0xffffff,i*1024+j*3,3)
    }
    fs.writeFileSync(1,out)
    """
    module = Path(__file__).resolve().parents[2] / "studio/current/current.wasm"
    out = subprocess.check_output(["node", "-e", js, module], input=unique.tobytes())
    table = np.frombuffer(out, np.uint8).reshape(len(unique), 1024, 3)
    check(np.array_equal(table[:, 0], unique), "unexpected noon grade")
    return table, ids.ravel()


def motion(rgb):
    delta = rgb - np.roll(rgb, 1, axis=-2)
    return delta, np.square(delta).mean(axis=(-2, -1)), (delta != 0).any(-1).sum(-1)


class Cell:
    def __init__(self, base, colors, labels, fixed, ground):
        self.palette = np.vstack([base, colors])
        self.labels = labels
        self.base = base
        self.static = len(self.palette)
        keys, inverse = np.unique(labels, return_inverse=True)
        self.inverse = inverse.ravel()
        p = self.palette.astype(float)
        self.options = keys[None, :]
        self.cost = np.zeros(1)
        if fixed or len(keys) == 1:
            return
        # A candidate maps colours consistently for the entire cyclic trace.
        # Try clipping an ink range and rescaling it to alternative endpoints.
        luma = p @ np.array([0.25, 0.625, 0.125])
        order = np.argsort(luma)
        lo, hi = np.triu_indices(len(p), 1)
        allowed = (np.arange(len(p)) >= lo[:, None]) & (
            np.arange(len(p)) <= hi[:, None]
        )
        allowed = allowed[:, np.argsort(order)]
        rank = luma[keys] - luma[keys].min()
        rank /= max(rank.max(), 1)
        fit = (
            p[order[lo], None, :] * (1 - rank[None, :, None])
            + p[order[hi], None, :] * rank[None, :, None]
        )

        def nearest(target):
            diff = p[None, None, :, :] - target[:, :, None, :]
            return np.argmin(
                np.square(diff).sum(-1) + 1e9 * (~allowed[:, None, :]), axis=-1
            )

        options = np.vstack([keys, nearest(p[keys][None, :, :]), nearest(fit)])
        # A single isolated flash may be repairable without moving any other ink.
        one = np.tile(keys, (len(keys) * len(p), 1))
        one[np.arange(len(one)), np.repeat(np.arange(len(keys)), len(p))] = np.tile(
            np.arange(len(p)), len(keys)
        )
        # A site can also show one of the painting's existing ground
        # colours. Release the old ground key to the nearest moving ink
        # before reusing that one static slot. No new ink is created.
        self.palette = np.vstack([self.palette, ground])
        alternatives = np.tile(keys, (len(keys) * len(ground), 1))
        alternatives[alternatives == 0] = 1 + np.square(p[1:] - p[0]).sum(-1).argmin()
        alternatives[
            np.arange(len(alternatives)), np.repeat(np.arange(len(keys)), len(ground))
        ] = np.tile(np.arange(len(ground)) + len(p), len(keys))
        p = self.palette.astype(float)
        # Keep a bright and dark ink for narrow motion. One is always
        # an existing moving ink, the other comes from the ground.
        low = np.repeat(np.arange(1, self.static), len(ground))
        high = np.tile(np.arange(self.static, len(p)), self.static - 1)
        rev = p[low].sum(1) > p[high].sum(1)
        low[rev], high[rev] = high[rev], low[rev]
        pairs = np.where(rank > 0.5, high[:, None], low[:, None])
        # A third tone can preserve small beats around a bright crest.
        dynamic = order[order > 0]
        tri = np.column_stack(
            [
                np.repeat(dynamic[:-1], len(ground)),
                np.repeat(dynamic[1:], len(ground)),
                np.tile(np.arange(self.static, len(p)), len(dynamic) - 1),
            ]
        )
        tri = np.take_along_axis(tri, p[tri].sum(2).argsort(1), axis=1)
        shoulder = tri[:, (rank > 0).astype(int) + (rank == 1)]
        options = np.vstack([options, one, alternatives, pairs, shoulder])
        _, first = np.unique(options, axis=0, return_index=True)
        options = options[np.sort(first)]
        # Count each directed colour transition once, including wrap,
        # instead of materialising a pose film for every candidate.
        k = len(keys)
        histogram = np.bincount(
            self.inverse * k + np.roll(self.inverse, 1), minlength=k * k
        ).reshape(k, k)
        src, dest = np.nonzero(histogram)
        weights = histogram[src, dest]
        total = len(labels) * 3
        trace = p[options]
        delta = trace[:, src] - trace[:, dest]
        energy = np.square(delta).sum(2) @ weights / total
        count = (delta != 0).any(2) @ weights
        if energy[0] == 0:
            return
        # Preserve timing, painted direction and an explicit per-cell floor
        # for cyclic RGB motion. Never turn a varying pixel into a hold.
        drift = np.square(trace - trace[0]).sum(2) @ histogram.sum(1) / total
        jitter = np.square(delta - delta[0]).sum(2) @ weights / total
        keep = (
            (energy >= 0.55**2 * energy[0])
            & (energy <= 1.2**2 * energy[0])
            & (count >= 0.8 * count[0])
        )
        keep &= (delta * delta[0]).sum(2) @ weights / total >= 0.55 * np.sqrt(
            energy[0] * energy
        )
        loss = drift + 0.25 * jitter
        indices = np.flatnonzero(keep)
        indices = indices[np.argsort(loss[indices], kind="stable")[:80]]
        self.options = options[indices]
        self.cost = loss[indices] * 0.12


def forest(adjacency):
    """Split at back edges. Pin their endpoints so skipped edges stay unchanged."""
    parent = {}
    order = []
    locks = set()
    for root in sorted(adjacency):
        if root in parent:
            continue
        parent[root] = None
        stack = [root]
        while stack:
            a = stack.pop()
            order.append(a)
            for b in sorted(adjacency[a]):
                if b not in parent:
                    parent[b] = a
                    stack.append(b)
                elif parent[a] != b and parent[b] != a:
                    locks.update((a, b))
    return order, parent, locks


def edge_risks(edges, ref, cells):
    # Limit each grading batch to roughly 16K source pixels.
    step = max(1, 16384 // (2 * len(ref) + 130))

    for start in range(0, len(edges), step):
        batch = edges[start : start + step]
        rgb = []
        for a, b in batch:
            rgb.extend([ref[:, a], ref[:, b], cells[a].palette, cells[b].palette])
        table, ids = grades(np.concatenate(rgb))
        pos = 0

        def take(n, table=table, ids=ids):
            nonlocal pos
            pos += n
            return table[ids[pos - n : pos]].astype(np.int32)

        for a, b in batch:
            x, y = take(len(ref)), take(len(ref))
            ca, cb = cells[a], cells[b]
            u, v = take(len(ca.palette)), take(len(cb.palette))
            cap = np.sqrt(np.square(x - y).sum(-1).max(0) / 3)
            ku, iu = np.unique(ca.options, return_inverse=True)
            kv, iv = np.unique(cb.options, return_inverse=True)
            peak = np.sqrt(np.square(u[ku, None] - v[None, kv]).sum(-1) / 3)
            # Max over lights commutes with max over the two supports.
            worst = (peak - cap).max(-1)
            left = worst[iu.reshape(ca.options.shape)].max(1)
            yield left[:, iv.reshape(cb.options.shape)].max(-1)


def balance_individual(source, regions, base, layers, held=None):
    """Min-sum on the pixel adjacency forest, with exact independent pose support."""
    edges = [
        (int(a), int(b))
        for _, _, p, q in interfaces(source, regions)
        for a, b in zip(p, q)
    ]
    adjacency = {}
    for a, b in edges:
        adjacency.setdefault(a, []).append(b)
        adjacency.setdefault(b, []).append(a)
    order, parent, locks = forest(adjacency)
    owners = regions.ravel()
    cells = {}
    ground = np.unique(base.reshape(-1, 3), axis=0)
    for x in order:
        colors, labels = layers[owners[x]]
        trace = labels.reshape(len(labels), -1)[:, x]
        fixed = x in locks or (held is not None and held.ravel()[x])
        cells[x] = Cell(base.reshape(-1, 3)[x], colors, trace, fixed, ground)
    risks = {}
    ref = source.reshape(len(source), -1, 3)
    for pair, risk in zip(edges, edge_risks(edges, ref, cells), strict=True):
        risks[pair] = risk
        risks[pair[::-1]] = risk.T
    # Message to each possible choice at the parent. Since pose labels
    # are private to a cell, adjacent edges are the only coupling.
    optimum = {}
    for a in reversed(order):
        b = parent[a]
        if b is None:
            continue
        risk = risks[a, b]
        cost = cells[a].cost[:, None] + np.maximum(0, risk) ** 2 + 15 * (risk > 0)
        cost[risk > max(0, risk[0, 0])] = np.inf
        optimum[a] = cost.argmin(0)
        cells[b].cost += cost.min(0)
    choice = {}
    changed = varying = 0
    before = after = 0.0
    for a in order:
        b = parent[a]
        cell = cells[a]
        k = cell.cost.argmin() if b is None else optimum[a][choice[b]]
        choice[a] = k
        final = cell.options[k][cell.inverse]
        orig = cell.palette[cell.labels].astype(float)
        new = cell.palette[final].astype(float)
        c0 = motion(orig)[1]
        c1 = motion(new)[1]
        check(c1 >= 0.55**2 * c0, "edge movement floor failed")
        before += c0
        after += c1
        varying += int(c0 > 0)
        changed += int((orig != new).any(-1).sum())
        static = final >= cell.static
        if static.any():
            cell.base[:] = cell.palette[final[static][0]]
            final[static] = 0
        cell.labels[:] = final
    start = np.array([risks[a, b][0, 0] for a, b in edges])
    end = np.array([risks[a, b][choice[a], choice[b]] for a, b in edges])
    check(np.all(end <= np.maximum(start, 0)), "individual edge regressed")
    return {
        "edges": len(edges),
        "fixedCyclePixels": len(locks),
        "varyingPixels": varying,
        "motionBefore": round(float(np.sqrt(before / max(1, len(cells)))), 4),
        "motionAfter": round(float(np.sqrt(after / max(1, len(cells)))), 4),
        "changes": changed,
        "aboveBefore": int((start > 0).sum()),
        "aboveAfter": int((end > 0).sum()),
        "peakBefore": float(start.max(initial=0)),
        "peakAfter": float(end.max(initial=0)),
    }
