"""Cross-check editable route assignment against emitted clock metadata."""

import json
from pathlib import Path

import numpy as np


def projection(info, folder):
    original = info["primary"]
    periods = info["periods"]
    if not (
        2 <= len(original) <= 5
        and 1 <= len(periods) <= len(original)
        and all(type(n) is int and 1 <= n <= 384 for n in periods + original)
    ):
        raise ValueError("invalid paths")
    if "sharedPaths" not in info:
        if len(periods) != len(original):
            raise ValueError("missing shared path metadata")
        return np.arange(len(original))
    meta = info["sharedPaths"]
    path = Path(folder) / "paths.json"
    if path.stat().st_size > 4096:
        raise ValueError("oversize paths")
    document = json.loads(path.read_text())
    refs = document["paths"]
    if (
        type(document.get("version")) is not int
        or document["version"] != 1
        or meta.get("version") != 1
        or type(refs) is not list
        or len(refs) != len(original)
        or not all(type(v) is int and 1 <= v <= len(refs) for v in refs)
        or refs[0] != 1
        or any(refs[v - 1] != v for v in refs)
    ):
        raise ValueError("invalid assignment")
    leads = sorted(set(refs))
    clocks = [leads.index(v) for v in refs]
    if (
        meta["leaders"] != leads
        or meta["regionClocks"] != [v + 1 for v in clocks]
        or len(meta["originalPeriods"]) != len(refs)
        or len(meta["originalPassages"]) != len(refs)
        or [meta["originalPeriods"][r - 1] for r in leads] != periods
        or [meta["originalPassages"][r - 1] for r in leads] != info["passages"]
    ):
        raise ValueError("path metadata mismatch")
    return np.array(clocks)


def physical(info, folder, regions):
    """Check localized assignments against both the map and the edit file."""
    import hashlib

    if "contactPaths" not in info:
        return projection(info, folder)[regions]
    if "sharedPaths" in info:
        raise ValueError("conflicting assignments")
    from falls_contact import localize
    from falls_maps import SWATCHES
    from PIL import Image

    projection(info, folder)
    meta = info["contactPaths"]
    for name, size in [("contacts.json", 8192), ("clock-owners.png", 8388608)]:
        path = folder / name
        if (
            path.stat().st_size > size
            or hashlib.sha256(path.read_bytes()).hexdigest() != meta["digests"][name]
        ):
            raise ValueError("bad contact digest")
    expected = localize(
        json.loads((folder / "contacts.json").read_text()),
        regions,
        len(info["periods"]),
    )
    with Image.open(folder / "clock-owners.png", formats=["PNG"]) as image:
        if (
            image.size != regions.shape[::-1]
            or image.mode != "RGB"
            or not np.array_equal(np.asarray(image), SWATCHES[expected])
        ):
            raise ValueError("physical map differs from contact plan")
    if int((expected != regions).sum()) != meta["changed"]:
        raise ValueError("incorrect contact size")
    return expected


def union_borders(ref, regions, targets):
    """Original sides first, then every newly split interior side once."""
    from falls_review import interfaces

    rows = list(interfaces(ref, regions))
    seen = set()
    ids = regions.ravel()
    for target in targets:
        for i, j, p, q in interfaces(ref, target):
            inside = ids[p] == ids[q]
            new = []
            for x, y in zip(p[inside].tolist(), q[inside].tolist(), strict=True):
                key = tuple(sorted((x, y)))
                if key not in seen:
                    new.append((x, y))
                    seen.add(key)
            if new:
                a, b = np.array(new).T
                rows.append((i, j, a, b))
    return rows


def by_clock_pair(ref, regions, target):
    owners = target.ravel()
    ids = regions.ravel()
    for _, _, p, q in union_borders(ref, regions, [target]):
        pairs = np.stack((ids[p], ids[q], owners[p], owners[q]), axis=1)
        for key in np.unique(pairs, axis=0):
            keep = (pairs == key).all(1)
            yield (*map(int, key), p[keep], q[keep])
