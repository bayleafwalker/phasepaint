"""Follow small painted details through consecutive poses on the same path."""

from io import BytesIO

import numpy as np
from PIL import Image
from reel import check


def brush(path, shape, files):
    if path is None:
        mask = np.full(shape, 255, np.uint8)
    else:
        check(path.stat().st_size <= 8388608, "detail mask too large")
        with Image.open(path, formats=["PNG"]) as image:
            check(
                image.size == shape[::-1]
                and image.mode == "L"
                and image.n_frames == 1
                and "transparency" not in image.info,
                "expected single 8-bit grayscale detail mask matching the painting",
            )
            mask = np.asarray(image)
    data = BytesIO()
    Image.fromarray(mask).save(data, format="PNG")
    files["detail-mask.png"] = data.getvalue()
    return mask


def match(luma, from_t, to_t, x, width, eligible, radius=3):
    """Integer 3×3 patches. Reject repeated texture, flat spots and large residuals."""
    h = luma.shape[1] // width
    offsets = np.arange(-radius, radius + 1)
    dy, dx = np.meshgrid(offsets, offsets, indexing="ij")
    dy, dx = dy.ravel(), dx.ravel()
    oy, ox = np.divmod(x, width)
    y1, x1 = oy[:, None] + dy, ox[:, None] + dx

    def inside(a, b):
        return (a >= 1) & (a < h - 1) & (b >= 1) & (b < width - 1)

    allowed = inside(y1, x1)
    ids = np.where(allowed, y1 * width + x1, width + 1)
    allowed &= eligible[ids]
    anchor = inside(oy, ox) & eligible[x]
    patch = np.array(
        [-width - 1, -width, -width + 1, -1, 0, 1, width - 1, width, width + 1]
    )
    template = luma[from_t[:, None], np.where(anchor, x, width + 1)[:, None] + patch]
    samples = luma[to_t[:, None, None], ids[:, :, None] + patch]
    error = np.square((samples - template[:, None]).astype(np.int32)).sum(2)
    error[~allowed] = 10**8
    pick = error.argmin(1)
    best, second = np.partition(error, 1, axis=1)[:, :2].T
    accept = (
        anchor
        & (np.ptp(template, axis=1) >= 12)
        & (best <= 9 * 28**2)
        & (best * 10 < second * 9)
    )
    return ids[np.arange(len(x)), pick], accept


def links(capture, route, cells, eligible):
    """Yield directed, reciprocal, nonstationary matches without crossing edits."""
    h, w = eligible.shape
    if min(h, w) < 3:
        return
    rgb = capture.reshape(len(capture), -1, 3)
    luma = rgb[:, :, 1].astype(np.int16)
    luma *= 2
    luma += rgb[:, :, 0]
    luma += rgb[:, :, 2]
    luma //= 4
    for step in (-1, 1):
        times = np.arange(len(route))
        times = times[route.take(times + step, mode="wrap") == route + step]
        for first in range(0, len(times) * len(cells), 1024):
            k = np.arange(first, min(first + 1024, len(times) * len(cells)))
            t = times[k // len(cells)]
            i = k % len(cells)
            u = (t + step) % len(route)
            dest, ok = match(luma, route[t], route[u], cells[i], w, eligible.ravel())
            ok &= dest != cells[i]
            if not ok.any():
                continue
            t, i, u, dest = t[ok], i[ok], u[ok], dest[ok]
            back, ok = match(luma, route[u], route[t], dest, w, eligible.ravel())
            ok &= back == cells[i]
            if ok.any():
                yield t[ok], i[ok], u[ok], dest[ok]


def guide(capture, route, cells, eligible, base, layer, targets, strength, mask):
    """Advect quantization residuals along accepted paths, keeping source shading."""
    colors, labels = layer
    grid = labels.reshape(len(route), -1)
    clip = capture.reshape(len(capture), -1, 3)
    count = np.zeros(targets.shape[:2], np.uint8)
    total = np.zeros_like(targets)
    for t, i, u, dest in links(capture, route, cells, eligible):
        keys = grid[u, dest]
        rgb = np.where(
            keys[:, None] > 0, colors[keys.astype(int) - 1], base.reshape(-1, 3)[dest]
        )
        total[t, i] += rgb.astype(float) - clip[route[u], dest]
        count[t, i] += 1
    weight = count.astype(float) * (strength * 0.04) * mask.ravel()[cells][None] / 255
    target = targets + total / np.maximum(count, 1)[:, :, None]
    return (
        target,
        weight,
        {"links": int(count.sum()), "guided": int((weight > 0).sum())},
    )


class Follow:
    """Author controls and selected-edition diagnostics, outside the playback pack."""

    def __init__(self, strength, path, shape, files):
        self.strength = strength
        self.mask = brush(path, shape, files)
        self.coverage = np.zeros(shape, np.uint8)
        self.edits = np.zeros(shape, np.uint8)

    def record(self, cells, eligible, changed):
        check(not (changed & ~eligible).any(), "unmatched detail changed")
        for image, events in [(self.coverage, eligible), (self.edits, changed)]:
            # Square root exposes infrequent edits, reserving black for none.
            image.flat[cells] = np.rint(255 * np.sqrt(events.mean(0))).astype(np.uint8)

    def save(self, files):
        for name, image in [
            ("detail-coverage.png", self.coverage),
            ("detail-edits.png", self.edits),
        ]:
            data = BytesIO()
            Image.fromarray(image).save(data, format="PNG")
            files[name] = data.getvalue()
