"""Translate editable paint ownership into fewer physical playback clocks."""

import json

import numpy as np
from reel import check


def read_links(path, count):
    check(path.stat().st_size <= 4096, "oversize shared path file")
    doc = json.loads(path.read_text())
    check(
        isinstance(doc, dict)
        and set(doc) == {"version", "paths"}
        and type(doc["version"]) is int
        and doc["version"] == 1,
        "expected shared path version 1",
    )
    paths = doc["paths"]
    check(
        type(paths) is list
        and len(paths) == count
        and all(type(v) is int and 1 <= v <= count for v in paths),
        "one path number per region",
    )
    # A follower takes the exact primary and handles of an existing
    # current. The first current retains the common comparison window.
    check(
        paths[0] == 1 and all(paths[v - 1] == v for v in paths),
        "first path must lead and every link must target a leader",
    )
    leaders = sorted(set(paths))
    clock = [leaders.index(n) for n in paths]
    return [v - 1 for v in leaders], clock


def merge(path, regions, lengths, routes, report, margins):
    leaders, clock = read_links(path, len(lengths))
    periods = [report["periods"][i] for i in leaders]
    report["sharedPaths"] = {
        "version": 1,
        "leaders": [n + 1 for n in leaders],
        "regionClocks": [i + 1 for i in clock],
        "originalPeriods": report["periods"],
        "originalPassages": report["passages"],
    }
    report["periods"] = periods
    report["passages"] = [report["passages"][i] for i in leaders]
    if margins is not None:
        # Keep at least the strongest original reserve for every distinct
        # clock pair, even when the edited groups interleave.
        report["sharedPaths"]["regionMargins"] = margins
        merged = [0] * (len(leaders) - 1)
        for span in range(1, len(merged) + 1):
            for i in range(len(clock)):
                for j in range(i + 1, len(clock)):
                    a, b = sorted((clock[i], clock[j]))
                    if b - a == span and max(merged[a:b]) < max(margins[i:j]):
                        merged[a] = max(margins[i:j])
        margins = merged
    return (
        np.array(clock, np.uint8)[regions],
        [lengths[i] for i in leaders],
        [routes[i] for i in leaders],
        [clock.count(i) for i in range(len(leaders))],
        margins,
    )


def fit(
    source,
    capture,
    paths,
    authored,
    regions,
    base,
    layers,
    held,
    follow=None,
    camera=None,
):
    """Solve synchronous cut colours pose by pose with cyclic motion guards."""
    from falls_review import interfaces

    fixed = set()
    by_clock = {}
    # Any active independent contact remains pinned, including the
    # interior cut introduced when only a strip follows another clock.
    for _, _, p, q in interfaces(source, regions):
        fixed.update(np.r_[p, q].tolist())
    owners = regions.ravel()
    for _, _, p, q in interfaces(source, authored):
        for x, y in zip(p.tolist(), q.tolist(), strict=True):
            if owners[x] == owners[y]:
                by_clock.setdefault(int(owners[x]), []).append((x, y))
    return [
        _fit_clock(
            source if camera is None else camera,
            capture,
            paths[clock],
            clock,
            edges,
            base,
            layers[clock],
            held,
            fixed,
            regions,
            follow,
        )
        for clock, edges in by_clock.items()
    ]


def _fit_clock(
    camera, capture, route, clock, edges, base, layer, held, fixed, regions, follow
):
    from falls_edges import forest, grades

    colors, labels = layer
    n = len(labels)
    grid = labels.reshape(n, -1)
    graph = {}
    for x, y in edges:
        graph.setdefault(x, []).append(y)
        graph.setdefault(y, []).append(x)
    order, parent, locks = forest(graph)
    locked = locks | fixed
    cells = np.array(order)
    ix = {x: i for i, x in enumerate(order)}
    # For a shared path, the true source pose is known on both sides.
    targets = capture.reshape(len(capture), -1, 3)[:, cells][route].astype(float)
    options = np.concatenate(
        [
            base.reshape(-1, 3)[cells, None],
            np.broadcast_to(colors, (len(cells), *colors.shape)),
        ],
        axis=1,
    )
    start = grid[:, cells]
    original = options[np.arange(len(cells)), start].astype(float)
    delta = original - np.roll(original, 1, axis=0)
    old_energy = np.square(delta).sum((0, 2))
    for k, x in enumerate(order):
        if old_energy[k] == 0 or (held is not None and held.ravel()[x]):
            locked.add(x)
    # Reuse the pairwise ink table across the entire boundary.
    palette, index = np.unique(options.reshape(-1, 3), axis=0, return_inverse=True)
    index = index.reshape(options.shape[:2])
    ref = camera.reshape(len(camera), -1, 3)[:, cells]
    table, ids = grades(palette)
    inks = table[ids[: len(palette)]].astype(np.int32)
    distance = np.stack(
        [np.sqrt(np.square(inks - rgb).sum(-1) / 3).astype(np.float32) for rgb in inks]
    )
    risks = {}
    children = [x for x in order if parent[x] is not None]
    step = max(1, 8192 // len(camera))
    for pos in range(0, len(children), step):
        batch = children[pos : pos + step]
        sides = [[ix[x], ix[parent[x]]] for x in batch]
        table, graded = grades(ref[:, sides].reshape(-1, 3))
        graded = graded.reshape(len(camera), len(batch), 2)
        for k, x in enumerate(batch):
            i, j = sides[k]
            d = table[graded[:, k, 0]].astype(np.int32) - table[graded[:, k, 1]]
            cap = np.sqrt(np.square(d).sum(-1).max(0) / 3).astype(np.float32)
            risks[x] = (distance[index[i, :, None], index[j]] - cap).max(-1)

    def solve(guidance=None):
        costs = {}
        choice = {}
        answer = start.copy()
        for x in reversed(order):
            i = ix[x]
            cost = np.square(options[i][None] - targets[:, i, None]).mean(-1)
            cost += 0.25 * np.square(options[i][None] - original[:, i, None]).mean(-1)
            if guidance is not None:
                desired, weights = guidance
                cost += weights[:, i, None] * np.square(
                    options[i][None] - desired[:, i, None]
                ).mean(-1)
                cost[
                    (weights[:, i, None] == 0)
                    & (start[:, i, None] != np.arange(cost.shape[1]))
                ] = np.inf
            for child in graph[x]:
                if parent[child] == x:
                    cost += costs.pop(child)
            if x in locked:
                cost[start[:, i, None] != np.arange(cost.shape[1])] = np.inf
            y = parent[x]
            if y is None:
                answer[:, i] = cost.argmin(1)
                continue
            j = ix[y]
            risk = risks[x]
            ceiling = np.maximum(0, risk[start[:, i], start[:, j]])
            actual = np.sqrt(np.square(targets[:, i] - targets[:, j]).mean(1))
            contrast = distance[index[i, :, None], index[j], 0]
            joint = (
                cost[:, :, None]
                + (80 * (risk > 0) + 12 * np.square(np.maximum(0, risk)))[None]
            )
            joint += 6 * np.square(
                np.maximum(0, contrast[None] - 0.82 * actual[:, None, None])
            )
            joint[risk[None] > ceiling[:, None, None]] = np.inf
            choice[x] = joint.argmin(1).astype(np.uint8)
            costs[x] = joint.min(1)
        for x in order:
            y = parent[x]
            if y is not None:
                answer[:, ix[x]] = choice[x][np.arange(n), answer[:, ix[y]]]
        return answer

    def guarded(guidance=None, extra=None):
        for attempt in range(10):
            result = solve(guidance)
            out = options[np.arange(len(cells)), result].astype(float)
            change = out - np.roll(out, 1, axis=0)
            energy = np.square(change).sum((0, 2))
            count = (change != 0).any(2).sum(0)

            def violates(previous, energy=energy, count=count, change=change):
                power = np.square(previous).sum((0, 2))
                events = (previous != 0).any(2).sum(0)
                return (
                    (energy < 0.55**2 * power)
                    | (energy > 1.2**2 * power)
                    | (count < 0.8 * events)
                    | ((change * previous).sum((0, 2)) < 0.55 * np.sqrt(energy * power))
                )

            bad = violates(delta)
            if extra is not None:
                bad |= violates(extra)
            if not bad.any():
                return result, attempt + 1
            locked.update(cells[bad].tolist())
            if attempt == 8:
                locked.update(order)
        raise ValueError("shared path movement changed")

    initial = start
    result, passes = guarded()
    metrics = {}
    if follow is not None:
        from falls_follow import guide

        grid[:, cells] = result
        start = result
        original = options[np.arange(len(cells)), start].astype(float)
        eligible = regions == clock
        if held is not None:
            eligible &= ~held
        desired, weights, detail = guide(
            capture,
            route,
            cells,
            eligible,
            base,
            layer,
            targets,
            follow.strength,
            follow.mask,
        )
        result, detail["passes"] = guarded(
            (desired, weights), original - np.roll(original, 1, axis=0)
        )
        changed = (options[np.arange(len(cells)), result] != original).any(2)
        follow.record(cells, weights > 0, changed)
        detail["changed"] = int(changed.sum())
        metrics["follow"] = detail
    grid[:, cells] = result
    if getattr(follow, "crest_paths", False):
        from falls_crest import carry

        metrics["crestPaths"] = carry(
            capture, route, cells, eligible, base, layer, follow, fixed
        )
    return {
        **metrics,
        "clock": clock + 1,
        "edges": len(edges),
        "changed": int((result != initial).sum()),
        "passes": passes,
        "locked": len(locked.intersection(order)),
    }
