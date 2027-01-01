"""Refit individual poses within existing ink support along shared and independent cuts."""

from collections import defaultdict

import numpy as np

from falls_edges import grades
from falls_review import interfaces


def tables(camera, edges, palettes, *, peak=False):
    # Every candidate stays inside the pixel's existing support. A matrix
    # expresses the mean price of a pair of inks across all daylight grades.
    ref = camera.reshape(len(camera), -1, 3)
    step = max(1, 8192 // len(ref))
    for pos in range(0, len(edges), step):
        batch = edges[pos : pos + step]
        values = [
            rgb
            for x, y in batch
            for rgb in (ref[:, x], ref[:, y], palettes[x], palettes[y])
        ]
        grade, ids = grades(np.concatenate(values))
        chunks = iter(np.split(ids, np.cumsum(list(map(len, values)))[:-1]))
        for x, y in batch:
            a, b, u, v = [grade[next(chunks)].astype(np.int32) for _ in range(4)]
            cap = np.sqrt(np.square(a - b).sum(-1).max(0) / 3)
            # Keep the 1,024-grade working set bounded for wide palettes.
            price = np.empty((len(u), len(v)))
            span = max(1, 256 // len(v))
            for start in range(0, len(u), span):
                diff = u[start : start + span, None] - v[None]
                over = np.sqrt(np.square(diff).sum(-1) / 3) - cap
                loss = (
                    (over > 0) * 350 + (over > 5) * 10000 + 4 * np.maximum(over, 0) ** 2
                )
                price[start : start + span] = over.max(-1) if peak else loss.mean(-1)
            yield x, y, price


def preserve(before, after):
    a = before - np.roll(before, 1, axis=0)
    b = after - np.roll(after, 1, axis=0)
    power = np.square(a).sum()
    energy = np.square(b).sum()
    return (
        0.8**2 * power <= energy <= 1.1**2 * power
        and (b != 0).any(1).sum() >= 0.9 * (a != 0).any(1).sum()
        and (a * b).sum() >= 0.85 * np.sqrt(power * energy)
    )


def guard(
    source, capture, routes, authored, regions, base, layers, held, camera=None
):
    owners = regions.ravel()
    synchronous = []
    for _, _, p, q in interfaces(source, authored):
        shared = owners[p] == owners[q]
        synchronous.extend(zip(p[shared].tolist(), q[shared].tolist(), strict=True))
    edges = [
        (int(x), int(y))
        for _, _, p, q in interfaces(source, regions)
        for x, y in zip(p, q, strict=True)
    ]
    edges.extend(synchronous)
    points = sorted({x for edge in edges for x in edge})
    keys, indices, palettes, views = {}, {}, {}, {}
    for x in points:
        colors, labels = layers[owners[x]]
        views[x] = labels.reshape(len(labels), -1)[:, x]
        keys[x], indices[x] = np.unique(views[x], return_inverse=True)
        palettes[x] = np.vstack([base.reshape(-1, 3)[x], colors])[keys[x]]
    graph = defaultdict(list)
    limit = source if camera is None else camera
    for x, y, price in tables(limit, edges, palettes):
        graph[x].append((y, price))
        graph[y].append((x, price.T))
    clip = capture.reshape(len(capture), -1, 3)
    changed = sites = reverted = 0
    for x in points:
        if len(keys[x]) < 2 or (held is not None and held.flat[x]):
            continue
        palette = palettes[x].astype(float)
        initial = indices[x]
        original = palette[initial]
        ref = clip[routes[owners[x]], x]
        risk = np.zeros((len(initial), len(palette)))
        for y, price in graph[x]:
            pair = price[:, indices[y]].T
            risk += pair if owners[x] == owners[y] else pair.mean(0)
        score = (
            np.square(ref[:, None] - palette).mean(2)
            + 0.3 * np.square(original[:, None] - palette).mean(2)
            + risk
        )
        current = risk[np.arange(len(initial)), initial]
        score[risk >= current[:, None]] = np.inf
        score[np.arange(len(initial)), initial] = (
            np.square(ref - original).mean(1) + current
        )
        result = score.argmin(1)
        if not np.any(result != initial):
            continue
        if not preserve(original, palette[result]):
            gain = (
                score[np.arange(len(initial)), initial]
                - score[np.arange(len(initial)), result]
            )
            proposed = result
            result = initial.copy()
            for pose in np.argsort(-gain, kind="stable"):
                if not gain[pose] > 0:
                    break
                result[pose] = proposed[pose]
                if not preserve(original, palette[result]):
                    result[pose] = initial[pose]
            if np.array_equal(result, initial):
                reverted += 1
                continue
        changed += int((result != initial).sum())
        sites += 1
        views[x][:] = keys[x][result]
        indices[x] = result
    return {"poses": changed, "sites": sites, "restored": reverted}
