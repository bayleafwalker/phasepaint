"""Cross-check every phase against direct indexing and real Blood seeks."""
from pathlib import Path
import tempfile
import os
import numpy as np
from convert import GRID, RESOLUTIONS, T, fit, lower, measure, pack, render
from check import compare, examples


def check(player):
    n = np.prod(GRID)
    for phases in RESOLUTIONS:
        curves = np.random.default_rng(42).integers(256, size=(24, T, 3), dtype=np.uint8)
        keys = np.arange(n) % (24*phases)
        keys[-1] = -1
        plate = np.zeros((n, 3), np.uint8)
        model = lower(plate, keys, curves, phases)
        target = curves[(keys//phases)[:, None], (np.arange(T)+(keys%phases)[:, None]*(T//phases)) % T]
        target[-1] = 0
        np.testing.assert_array_equal(render(*model), target)
        if player and phases in (96, 384):
            with tempfile.TemporaryDirectory() as tmp:
                compare(player, Path(tmp), model, target, [0, 1, 15, 16, 23, 24, 191, 383])
    for invalid in [0, 1, 17, 80, 383, 768]:
        try:
            lower(plate, keys, curves, invalid)
        except ValueError:
            continue
        raise AssertionError('invalid phase accepted')
    bar = next(v for k, v in examples() if k == 'bar')
    errors = []
    for phases in (16, 96, 384):
        model = fit(bar, 2, phases=phases)
        stats = measure(bar, model)
        errors.append(stats['rmse'])
        print(phases, stats, len(pack(*model)), flush=True)
        if phases == 384 and player:
            with tempfile.TemporaryDirectory() as tmp:
                compare(player, Path(tmp), model, bar, [0, 1, 37, 191, 382, 383])
    assert errors[0] > errors[1] > errors[2] == 0


if __name__ == '__main__':
    check(os.environ.get('PLAYER'))
