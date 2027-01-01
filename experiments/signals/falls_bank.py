"""Repair aligned severe sides on the same pair of clocks."""

from collections import Counter

import numpy as np

from falls_dwell import schedule
from falls_join import tables
from falls_review import interfaces


def keeps_motion(old, new):
    a = old - np.roll(old, 1, axis=0)
    b = new - np.roll(new, 1, axis=0)
    power = np.square(a).sum()
    energy = np.square(b).sum()
    return (
        power > 0
        and 0.96**2 * power <= energy <= 1.05**2 * power
        and (b != 0).any(1).sum() >= (a != 0).any(1).sum()
        and (a * b).sum() >= 0.88 * np.sqrt(power * energy)
    )


def repair(
    source,
    capture,
    routes,
    authored,
    regions,
    base,
    layers,
    held,
    mode,
    camera=None,
):
    owner = regions.ravel()
    width = regions.shape[1]
    edges = set()
    for assignment in (authored, regions):
        for _, _, p, q in interfaces(source, assignment):
            edges.update(
                (min(x, y), max(x, y))
                for x, y in zip(p.tolist(), q.tolist(), strict=True)
            )
    degree = Counter(x for pair in edges for x in pair)
    aligned = {}
    for x, y in sorted(edges):
        step = width if y - x == 1 else 1
        for sign in (-1, 1):
            u, v = x + sign * step, y + sign * step
            if (
                (u, v) in edges
                and (step == width or u // width == x // width)
                and owner[x] == owner[u]
                and owner[y] == owner[v]
            ):
                aligned.setdefault((x, y), []).append((u, v))
    sites = sorted({x for edge in aligned for x in edge})
    palette, keys = {}, {}
    for x in sites:
        colors, labels = layers[owner[x]]
        palette[x] = np.vstack([base.reshape(-1, 3)[x], colors])
        keys[x] = labels.reshape(len(labels), -1)[:, x]
    limit = source if camera is None else camera
    peak = {
        (x, y): risk for x, y, risk in tables(limit, list(aligned), palette, peak=True)
    }

    def exposure(a, b):
        values = peak[a, b]
        if owner[a] == owner[b]:
            return values[keys[a], keys[b]]
        return values[keys[a][:, None], keys[b]]

    # Retain the original candidate set. Visiting a left-hand side may
    # already have removed the adjoining risk by the time we reach it.
    exposed = {}
    if mode == "feather":
        playback = schedule([len(labels) for _, labels in layers])[1:]
        for (x, y), adjacent in aligned.items():
            first = exposure(x, y) > 5
            if first.any() and any(
                (first & (exposure(a, b) > 5)).any() for a, b in adjacent
            ):
                # Give priority to observed overlaps on the author's dwell
                # profile. Preserve all-phase checks when breaking ties.
                left, right = playback[owner[x]], playback[owner[y]]
                index = left if owner[x] == owner[y] else (left, right)
                joined = first[index] & np.logical_or.reduce(
                    [exposure(a, b)[index] > 5 for a, b in adjacent]
                )
                exposed[x, y] = (left[joined], right[joined])
    clip = capture.reshape(len(capture), -1, 3)
    changed = edits = 0
    for (x, y), adjacent in aligned.items():
        sync = owner[x] == owner[y]

        others = sum((exposure(a, b) > 5).astype(int) for a, b in adjacent)
        if not others.any() and (x, y) not in exposed:
            continue
        witness = exposed.get((x, y))
        for site in (x, y):
            if degree[site] != 1 or (held is not None and held.flat[site]):
                continue
            row = keys[site]
            old = row.copy()
            rgb = palette[site].astype(float)
            before = rgb[old]
            ref = clip[routes[owner[site]], site]
            weight = others if site == x or sync else others.T
            for _ in range(6):
                over = exposure(x, y)
                if site == y and not sync:
                    over = over.T
                active = (over > 5) & (weight > 0)
                if mode == "feather" and not active.any():
                    active = over > 10
                at = np.flatnonzero(active.reshape(len(row), -1).any(1))
                if not len(at):
                    break
                best = None
                start = np.sum(weight * (over > 5))
                for i in at:
                    for move in (-1, 1) if mode == "retime" else range(len(rgb)):
                        trial = row.copy()
                        if mode == "retime":
                            j = (i + move) % len(row)
                            trial[i], trial[j] = row[j], row[i]
                        else:
                            trial[i] = move
                        if trial[i] == row[i] or not keeps_motion(before, rgb[trial]):
                            continue
                        a, b = (trial, keys[y]) if site == x else (keys[x], trial)
                        after = peak[x, y][a, b] if sync else peak[x, y][a[:, None], b]
                        if site == y and not sync:
                            after = after.T
                        count = np.sum(weight * (after > 5))
                        if (
                            count > start
                            or (
                                count == start
                                and (
                                    mode != "feather"
                                    or (after > 5).sum() >= (over > 5).sum()
                                )
                            )
                            or (after > 5).sum() > (over > 5).sum()
                            or after.max() > over.max()
                        ):
                            continue
                        seen = 0
                        if witness is not None:
                            index = (
                                witness[0]
                                if sync
                                else witness
                                if site == x
                                else witness[::-1]
                            )
                            seen = (after[index] > 5).sum()
                        score = (
                            count,
                            seen,
                            (after > 5).sum(),
                            np.square(rgb[trial] - ref).sum(),
                        )
                        if best is None or score < best[0]:
                            best = score, trial
                if best is None:
                    break
                row[:] = best[1]
            changed += int((old != row).sum())
            edits += int((old != row).any())
    return {"poses": changed, "sites": edits, "sides": len(aligned)}
