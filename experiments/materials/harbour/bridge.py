"""Private build process for the pinned external compiler. Only numeric data crosses the boundary."""
import hashlib
import inspect
import json
from pathlib import Path
import struct
import sys
import time
from types import CellType, FunctionType

import numpy as np


class Packet:
    def __init__(self):
        self.payload = bytearray()
        self.blocks = []
        self.masks = {}
        self.waves = {}

    def add(self, data, dtype):
        self.payload.extend(bytes(-len(self.payload) % 8))
        raw = np.asarray(data, dtype=dtype).tobytes()
        self.blocks.append([len(self.payload), len(raw)])
        self.payload.extend(raw)
        return len(self.blocks) - 1

    def mask(self, addresses):
        bits = np.zeros(1720 * 720, dtype=np.uint8)
        bits[addresses] = 1
        data = np.packbits(bits, bitorder='little')
        key = data.tobytes()
        if key not in self.masks:
            self.masks[key] = self.add(data, 'u1')
        return self.masks[key]

    def packet(self, scene):
        header = json.dumps(dict(scene, blocks=self.blocks), separators=(',', ':'),
                            allow_nan=False, ensure_ascii=False).encode('utf-8')
        return struct.pack('<4sI', b'HB01', len(header)) + header + bytes(-len(header) % 8) + self.payload

    def shades(self, kernel, values):
        """Query the external ripple evaluator once per tick with a diagnostic grayscale palette.

        The inputs are from one verified build. Substitute just the sample addresses and palette
        on a detached evaluator. No executable, callable or code object enters a packet.
        """
        sample = dict(values, at=np.arange(512), address=np.arange(512) * 256, signal=None,
                      static=np.broadcast_to(np.arange(64)[:, None], (64, 256)))
        cells = tuple(CellType(sample[key]) for key in kernel.__code__.co_freevars)
        probe = FunctionType(kernel.__code__, kernel.__globals__, closure=cells)
        result = np.empty((576, 512), dtype=np.uint8)
        for t in range(576):
            probe(result[t], t)
        groups = []
        for group in np.hsplit(result, 4):
            key = group.tobytes()
            if key not in self.waves:
                # The second half of a turn is almost a negative of the first.
                # Store both the horizontal prediction error and all exceptions.
                a, b = np.hsplit(group, 2)
                deltas = np.diff(a, axis=1, prepend=np.zeros((576, 1), dtype=np.uint8))
                residual = b + a - 63
                self.waves[key] = self.add(np.stack((deltas, residual)), 'u1')
            groups.append(self.waves[key])
        return groups


def material(packet, layer, kernel):
    v = inspect.getclosurevars(kernel).nonlocals
    out = {k: val for k, val in layer.items() if k not in ('path', 'area', 'exclude', 'select')}
    kind = layer['kind']
    if kind in ('light', 'ripple'):
        out['mask'] = packet.mask(v['at'])
    if kind == 'ripple':
        out['groups'] = packet.shades(kernel, v)
        out['phase'] = packet.add(np.diff(v['address'] >> 8, prepend=0), '<i2')
    elif kind == 'snow':
        out['shape'] = np.stack((v['dx'], v['dy'], v['gain']), axis=1).tolist()
        # Sample particle paths, never full frames. Encode temporal differences
        # along each path so the browser needs no random or trigonometric kernel.
        scratch = np.zeros(1720 * 720, dtype=np.uint32)
        centers = np.stack([kernel(scratch, t)[::len(v['dx'])] for t in range(576)]).T
        for key, axis in [('x', centers % 1720), ('y', centers // 1720)]:
            out[key] = packet.add(np.diff(axis, axis=1, prepend=0), '<i2')
        out['points'] = packet.add(np.stack((v['start'], v['amplitude'])), '<f8')
        out['fade'] = 1 / 12
    elif kind == 'cycle':
        out['path'] = packet.add(np.diff(v['at'], prepend=0), '<i4')
    elif kind != 'light':
        raise ValueError(f'Unsupported material {kind}')
    return out


def effect(packet, spec, compiled, world):
    out = {**spec, 'mask': packet.mask(world._masks[spec['region']])}
    if spec['op'] == 'wave':
        v = inspect.getclosurevars(compiled).nonlocals
        order = np.argsort(v['at'])
        colors, inverse = np.unique(v['ink'][order], axis=0, return_inverse=True)
        if not np.array_equal(v['at'][order], world._masks[spec['region']]):
            raise ValueError('Wave addresses do not cover the expected region')
        delays = np.diff(v['delay'][order], prepend=0)
        if (np.max(np.abs(delays)) > 32767 or len(colors) > 32767 or
                v['delay'].min() < 0 or v['delay'].max() > 65535):
            raise ValueError('Wave does not fit the signed 16-bit profile')
        out['time'] = packet.add(delays, '<i2')
        out['hue'] = packet.add(np.diff(inverse.ravel(), prepend=0), '<i2')
        out['ink'] = packet.add(colors, '<f4')
        out['pulse'] = packet.add(v['profile'], '<f4')
    return out


def compile_scene(scene):
    packet = Packet()
    world = scene.world
    body = dict(
        name=scene.spec['id'], size=scene.spec['size'], frames=scene.frames, fps=scene.fps,
        plate=packet.add(scene.indices, 'u1'), palette=packet.add(scene.palette, 'u1'),
        lights={name: packet.add(table, '<f8') for name, table in scene.signals.items()},
        materials=[material(packet, spec, fn) for spec, (_, fn) in
                   zip(scene.spec['layers'], scene.layers, strict=True)],
        timeline=world.spec['timeline'], snow=world.snow_gain,
        effects=[effect(packet, spec, fn, world) for spec, fn in
                 zip(world.spec['effects'], world._effects, strict=True)])
    return packet.packet(body)


def main():
    directory, name, mode, output, *extra = sys.argv[1:]
    sys.path.insert(0, directory)
    import pixel_scene
    scene = pixel_scene.load(Path(directory) / 'pixel_scenes' / name)
    target = Path(output)
    if mode == 'build':
        target.write_bytes(compile_scene(scene))
    elif mode == 'check':
        rows = []
        for ms in map(int, extra):
            for branch in scene.world.branches:
                start = time.perf_counter_ns()
                buf = scene.rgba_at(ms, branch=branch)
                duration = (time.perf_counter_ns() - start) / 1e6
                rows.append([ms, branch, hashlib.sha256(buf).hexdigest(), duration])
        target.write_text(json.dumps(rows))
    elif mode == 'frame':
        ms, branch = extra
        target.write_bytes(scene.rgba_at(int(ms), branch=branch))
    else:
        raise ValueError('Unexpected mode')


if __name__ == '__main__':
    main()
