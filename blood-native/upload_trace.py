"""Measure software SDL updates on repeatable, identical Blood sample traces."""
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile

from pacing import ROOT, NS, build


def measure(path, ticks):
    script = ''.join(f'{(t*NS+143)//144} 0 1\n' for t in ticks[1:]).encode()
    log = subprocess.check_output([path / 'player', '--hz', '144'], input=script,
        env=dict(os.environ, PP_PACK_DIR=str(path), PP_TEST_UPLOAD='1', PP_EVENT_LOG=''),
        timeout=30).decode().splitlines()
    seen = [int(row.split()[1]) for row in log if row.startswith('sample ')]
    if ticks != seen or not log[-1].startswith('upload '):
        raise ValueError('incomplete or mistimed replay')
    return tuple(map(int, log[-1].split()[1:]))


def traces(path):
    shutil.copy(ROOT / 'packs/demo.qfp.gz', path / 'demo.qfp.gz')
    for name, ticks in [('steady', list(range(385))),
                        ('stalls', [i*7//4 for i in range(385)])]:
        trials = [measure(path, ticks) for _ in range(5)]
        if len({x[:2] for x in trials}) != 1:
            raise ValueError('unstable transfer plan')
        calls, size, _ = trials[0]
        print(name, calls, 'calls', size, 'bytes', statistics.median(x[2] for x in trials)/1e6,
              'median ms', flush=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        build(Path(tmp))
        traces(Path(tmp))
