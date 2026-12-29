"""Grow sparse strokes into independently timed regions of a locked camera."""

import json
from hashlib import sha256
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import label
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from falls_maps import SWATCHES
from reel import check


def pins(path, width, height, streams):
    check(path.stat().st_size <= 8388608, "oversize anchor file")
    data = path.read_bytes()
    if data.startswith(b"\x89PNG"):
        with Image.open(BytesIO(data), formats=["PNG"]) as image:
            check(
                image.size == (width, height) and image.n_frames == 1,
                "anchor dimensions or frames",
            )
            rgba = np.asarray(image.convert("RGBA"))
            check((rgba[:, :, 3] == 255).all(), "anchor image must be opaque")
        rgb = rgba[:, :, :3]
        grid = np.zeros((height, width), np.uint8)
        for i, swatch in enumerate(SWATCHES[:streams]):
            grid[(rgb == swatch).all(-1)] = i + 1
        check(np.all((grid > 0) | (rgb == 0).all(-1)), "unknown anchor colour")
        names = [f"Current {i + 1}" for i in range(streams)]
    else:
        check(len(data) <= 65536, "anchor description too large")
        doc = json.loads(data)
        check(
            isinstance(doc, dict)
            and set(doc) == {"width", "height", "regions"}
            and (doc["width"], doc["height"]) == (width, height),
            "anchor dimensions or fields",
        )
        records = doc["regions"]
        check(
            isinstance(records, list) and len(records) == streams,
            "expected one record per stream",
        )
        grid = np.zeros((height, width), np.uint8)
        names = []
        for i, entry in enumerate(records):
            check(
                isinstance(entry, dict) and set(entry) == {"name", "strokes"},
                "invalid anchor record",
            )
            name = entry["name"]
            check(
                isinstance(name, str)
                and name.isprintable()
                and 1 <= len(name.strip()) <= 60
                and name not in names,
                "missing or duplicate current name",
            )
            names.append(name)
            image = Image.new("L", (width, height))
            pen = ImageDraw.Draw(image)
            check(isinstance(entry["strokes"], list), "expected anchor strokes")
            for stroke in entry["strokes"]:
                check(isinstance(stroke, list) and stroke, "empty anchor stroke")
                for point in stroke:
                    check(
                        isinstance(point, list)
                        and len(point) == 2
                        and all(type(x) is int for x in point)
                        and 0 <= point[0] < width
                        and 0 <= point[1] < height,
                        "anchor point outside working grid",
                    )
                if len(stroke) == 1:
                    pen.point(tuple(stroke[0]), fill=1)
                else:
                    pen.line(list(map(tuple, stroke)), fill=1, width=1)
            mask = np.asarray(image) > 0
            check(not grid[mask].any(), "overlapping anchors")
            grid[mask] = i + 1
    check(
        (np.bincount(grid.ravel(), minlength=streams + 1)[1:] > 0).all(),
        "missing anchors",
    )
    return grid, names, sha256(data).hexdigest()


def grow(clip, grid, streams):
    """Shortest paths on a four-neighbour graph, with deterministic tie order."""
    _, h, w, _ = clip.shape
    check(grid.shape == (h, w) and grid.max() <= streams, "invalid anchor grid")
    # Edge costs combine a spatial step with the RMS RGB difference over the
    # whole scan. Moving foam costs more to cross than one flat surface.
    nodes = np.arange(h * w, dtype=np.int32).reshape(h, w)
    edges = []
    for axis in (1, 2):
        energy = np.zeros((h - (axis == 1), w - (axis == 2)), np.float64)
        for start in range(0, len(clip), 8):
            part = clip[start : start + 8].astype(np.float32)
            energy += np.square(np.diff(part, axis=axis)).sum(
                axis=(0, 3), dtype=np.float64
            )
        distance = 16 + np.rint(np.sqrt(energy / (3 * len(clip))))
        u, v = (nodes[:-1], nodes[1:]) if axis == 1 else (nodes[:, :-1], nodes[:, 1:])
        edges.append((u.ravel(), v.ravel(), distance.ravel()))
    a, b, c = (np.concatenate(parts) for parts in zip(*edges, strict=True))
    graph = csr_matrix((c, (a, b)), shape=(h * w, h * w))
    graph = graph + graph.T
    result = np.zeros(h * w, np.uint8)
    distance = np.full(h * w, np.inf)
    for i in range(streams):
        seeds = np.flatnonzero(grid == i + 1)
        check(seeds.size > 0, "missing anchors")
        local = dijkstra(graph, indices=seeds, min_only=True)
        better = local < distance
        result[better] = i
        distance[better] = local[better]
    result = result.reshape(h, w)
    check(np.array_equal(result[grid > 0] + 1, grid[grid > 0]), "lost anchor")
    return result


def segment(clip, source, streams):
    _, h, w, _ = clip.shape
    grid, names, digest = pins(source, w, h, streams)
    regions = grow(clip, grid, streams)
    annotation = np.vstack([np.zeros((1, 3), np.uint8), SWATCHES])
    buffer = BytesIO()
    Image.fromarray(annotation[grid]).save(buffer, format="PNG")
    facts = []
    for i, name in enumerate(names):
        ids, count = label(regions == i)
        outer = np.unique(np.r_[ids[0, :], ids[-1, :], ids[:, 0], ids[:, -1]])
        facts.append(
            {
                "name": name,
                "pinned": int((grid == i + 1).sum()),
                "area": int((regions == i).sum()),
                "components": count,
                "enclosed": int(count - np.count_nonzero(outer)),
            }
        )
    return regions, buffer.getvalue(), {"sha256": digest, "regions": facts}
