"""Compare frames from the native player with the simulated season, and the growth rule with state.mjs.

usage: check.py PLAYER NODE
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np

import frost
from frost import paint, ROOT

player, node = sys.argv[1:]
js = f"""import {{arrivals}} from '{(ROOT/'experiments/state/state.mjs').as_uri()}'
const o = {{width: 64, height: 40, seed: 11, epochLength: 192, density: 9}}
console.log(JSON.stringify([0n, 7n, 2n**40n + 5n].map(e => Array.from(arrivals(o, e)))))"""
theirs = json.loads(subprocess.check_output([node, '--input-type=module', '-e', js]))
for epoch, want in zip((0, 7, 2**40+5), theirs):
    assert np.array_equal(frost.arrivals(np.ones((40, 64), bool), 11, epoch, 9, 192).ravel(), want), epoch

rgb = paint.read(ROOT/'demo.png', 'RGB')
where = frost.land(rgb)
cells = where[::2, ::2]
up = lambda a: a.repeat(2, 0).repeat(2, 1)
with tempfile.TemporaryDirectory() as d:
    for epoch in (0, 1):
        period = 1536
        subprocess.run([sys.executable, str(Path(frost.__file__)), f'{d}/demo.qfp.gz', '--epoch', str(epoch)], check=True, stdout=subprocess.DEVNULL)
        freeze = up(frost.arrivals(cells, 11, epoch, 3, 192))
        thaw = up(frost.arrivals(cells, int(frost.mix(11, 1)), epoch, 9, 192)).clip(max=191) + 192
        def frame(tick):
            raw = subprocess.check_output([player, '--seek', 'demo', str(tick)], env={**os.environ, 'PP_PACK_DIR': d}, stderr=subprocess.DEVNULL)
            return np.frombuffer(raw, np.uint8).reshape(720, 1720, 4)[..., :3]
        for step in (0, 1, 15, 16, 97, 191, 192, 230, 300, 383):
            for tick in {step*4, step*4+3 + period*10**9}:
                white = (frame(tick) != rgb).any(-1) & where
                may = where & (freeze <= step) & (step < thaw + 8)
                must = where & (freeze <= step) & (step < thaw - 8)
                # A tint can land on the plate's own colour, so allow a few equal pixels.
                assert not (white & ~may).any(), (epoch, tick)
                assert (must & ~white).sum() <= where.sum()*.001, (epoch, tick, int((must & ~white).sum()))
        assert not ((frame(0) != rgb).any(-1) & where & (freeze > 0)).any()
print('growth matches state.mjs; two seasons match the native player at 20 seeks each')
