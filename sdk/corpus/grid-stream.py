"""Reconstruct a compact delta stream across a refused camera and a displaced read."""
from pathlib import Path
import hashlib
import io
import json
import subprocess
import sys

from delta import apply
from stream import packet


def replay(root, command):
    cases = json.loads((root/'grid.json').read_bytes())
    rows = {r['name']:r for r in cases}
    paint = root/'grid.qfp.gz'
    args = [*command, paint]
    bad = subprocess.check_output([*args,'--save','--view','0','0','19','1','27','15'], timeout=30)
    sequence = ['across', None, 'across', 'stationary', None, 'across']
    data = b''.join(packet(bad if name is None else (root/f'grid-{name}.pr').read_bytes())
                    for name in sequence)
    result = subprocess.run([*args,'--stream-delta','405','--grid-pixels','18','--grid-strips','4'],
                            input=data,capture_output=True,timeout=30,check=True)
    stream = io.BytesIO(result.stdout)
    frame = None
    for name, length in zip(sequence,[1620,None,0,496,None,496]):
        header = stream.readline()
        if name is None:
            if header != b'0 0 limit\n':
                raise ValueError(f'expected grid refusal, got {header!r}')
            continue
        if header != f'27 15 {length}\n'.encode():
            raise ValueError(f'{name} expected {length} bytes, got {header!r}')
        frame = apply(frame,27,15,stream.read(length))
        if hashlib.sha256(frame).hexdigest() != rows[name]['rgba256']:
            raise ValueError(f'{name} retained pixels differ')
    if stream.read() or result.stderr:
        raise ValueError('unexpected trailing output')
    print('Compact stream matched full, unchanged and two 496-byte patches across two refusals')


if __name__ == '__main__':
    replay(Path(sys.argv[1]), sys.argv[2:])
