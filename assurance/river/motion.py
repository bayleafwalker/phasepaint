"""Does the light on both sides of a cut still change together?"""

import numpy as np

LIGHT = np.array([0.299, 0.587, 0.114])


def shared(left, right):
    """Correlate tick-to-tick light change across each side of a cut.

    Both arrays are (ticks, sides, RGB). `weighted` counts a side by how much
    it moves, `median` counts moving sides alike. Still sides have no answer.
    """
    if left.shape != right.shape or left.ndim != 3 or len(left) < 3:
        raise ValueError("expected matching tick by side colours")
    x, y = (np.diff(v @ LIGHT, axis=0) for v in (left, right))
    x, y = x - x.mean(0), y - y.mean(0)
    size = np.sqrt(np.square(x).sum(0) * np.square(y).sum(0))
    moving = size > 1e-6
    if not moving.any():
        return {"sides": 0, "weighted": None, "median": None}
    product = (x * y).sum(0)[moving]
    size = size[moving]
    return {
        "sides": int(moving.sum()),
        "weighted": round(float(product.sum() / size.sum()), 3),
        "median": round(float(np.median(product / size)), 3),
    }
