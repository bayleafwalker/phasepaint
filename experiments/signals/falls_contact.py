"""Grow a clock assignment into a neighbouring region without swallowing its path."""

import hashlib
import json
from io import BytesIO

import numpy as np
from falls_maps import SWATCHES
from PIL import Image
from reel import check
from scipy.ndimage import binary_dilation


def localize(doc, regions, count):
    check(
        type(doc) is dict
        and set(doc) == {"version", "contacts"}
        and type(doc["version"]) is int
        and doc["version"] == 1
        and type(doc["contacts"]) is list
        and 1 <= len(doc["contacts"]) <= 32,
        "expected 1..32 version 1 contacts",
    )
    h, w = regions.shape
    result = regions.copy()
    seeds = []
    for entry in doc["contacts"]:
        check(
            type(entry) is dict
            and set(entry)
            in (
                {"leader", "follower", "width"},
                {"leader", "follower", "width", "rect"},
            ),
            "expected leader, follower, width and optional rect",
        )
        a, b, d = entry["leader"], entry["follower"], entry["width"]
        check(
            all(type(v) is int for v in (a, b, d))
            and 1 <= a <= count
            and 1 <= b <= count
            and a != b
            and 1 <= d <= 32,
            "invalid contact clocks or width",
        )
        rect = entry.get("rect", [0, 0, w, h])
        check(
            type(rect) is list and len(rect) == 4 and all(type(v) is int for v in rect),
            "expected integer rect",
        )
        x, y, s, t = rect
        check(
            x >= 0 and y >= 0 and s > 0 and t > 0 and x + s <= w and y + t <= h,
            "contact rect outside painting",
        )
        area = np.zeros_like(regions, dtype=bool)
        area[y : y + t, x : x + s] = True
        allow = area & (regions == b - 1)
        first = binary_dilation(regions == a - 1) & allow
        check(first.any(), "contact has no shared side")
        mask = first if d == 1 else binary_dilation(first, iterations=d - 1, mask=allow)
        check(np.all(result[mask] == b - 1), "contact strips overlap")
        seeds.append((a - 1, first))
        result[mask] = a - 1
    check(
        all(((regions == i) & (result == i)).any() for i in range(count)),
        "contact consumes whole region",
    )
    for owner, seed in seeds:
        check(
            np.all(binary_dilation((regions == owner) & (result == owner))[seed]),
            "contact lost its leading side",
        )
    cuts = sum(np.count_nonzero(np.diff(result, axis=k)) for k in (0, 1))
    check(
        cuts <= max(32, max(h * 4, w) * (count - 1)), "contact ownership too fragmented"
    )
    return result


def assign(path, regions, count, report, files):
    check(path.stat().st_size <= 8192, "oversize contacts")
    doc = json.loads(path.read_text())
    target = localize(doc, regions, count)
    png = BytesIO()
    Image.fromarray(SWATCHES[target]).save(png, format="PNG")
    files["clock-owners.png"] = png.getvalue()
    files["contacts.json"] = (json.dumps(doc, separators=(",", ":")) + "\n").encode()
    report["contactPaths"] = {
        "changed": int((target != regions).sum()),
        "digests": {
            name: hashlib.sha256(files[name]).hexdigest()
            for name in ["contacts.json", "clock-owners.png"]
        },
    }
    return target
