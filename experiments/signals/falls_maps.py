"""Portable, source-bound editing maps for the current compiler."""

import json
from hashlib import sha256
from io import BytesIO

import numpy as np

from reel import check

SWATCHES = np.array(
    [[49, 171, 209], [254, 184, 70], [157, 90, 198], [100, 206, 126], [244, 98, 102]],
    dtype=np.uint8,
)


def prepare(clip, count, hz, regions, streams, folder, *, proposal=None):
    from PIL import Image

    h, w = clip.shape[1:3]
    binding = {
        "version": 1,
        "width": w,
        "height": h,
        "samples": len(clip),
        "searchSamples": count,
        "hz": hz,
        "streams": streams,
        "rgbSHA256": sha256(clip).hexdigest(),
    }
    held = np.zeros_like(regions, dtype=bool)
    original = regions
    if proposal is not None:
        regions = proposal
    if folder is not None:
        manifest = folder / "binding.json"
        check(
            manifest.stat().st_size <= 4096
            and json.loads(manifest.read_text()) == binding,
            "maps belong to another shot or sampling profile",
        )

        def pixels(name):
            path = folder / name
            check(path.stat().st_size <= 8_388_608, "oversize edit map")
            with Image.open(path, formats=["PNG"]) as image:
                check(
                    image.size == (w, h) and image.n_frames == 1,
                    "map dimensions or frames",
                )
                rgba = np.asarray(image.convert("RGBA"))
                check(np.all(rgba[:, :, 3] == 255), "map must be opaque")
                return rgba[:, :, :3]

        assignment = pixels("owners.png")
        regions = np.full((h, w), 255, np.uint8)
        for i, ink in enumerate(SWATCHES[:streams]):
            regions[(assignment == ink).all(-1)] = i
        check(np.all(regions < streams), "unknown ownership colour")
    # Bound interface working sets even on deliberately fragmented input.
    edges = np.count_nonzero(np.diff(regions, axis=0)) + np.count_nonzero(
        np.diff(regions, axis=1)
    )
    check(edges <= max(32, max(h * 4, w) * (streams - 1)), "ownership too fragmented")
    if folder is not None:
        mask = pixels("hold.png")
        held = (mask == 255).all(-1)
        check(np.all(held | (mask == 0).all(-1)), "hold map must be black or white")
    files = {"binding.json": (json.dumps(binding, indent=2) + "\n").encode()}
    for name, array in [
        ("owners.png", SWATCHES[regions]),
        ("hold.png", held.astype(np.uint8) * 255),
    ]:
        buffer = BytesIO()
        Image.fromarray(array).save(buffer, format="PNG")
        files[name] = buffer.getvalue()
    stats = {
        "changedOwners": int((regions != original).sum())
        if original is not None
        else int(regions.size),
        "held": int(held.sum()),
        "digests": {k: sha256(v).hexdigest() for k, v in files.items()},
    }
    return regions, held, files, stats
