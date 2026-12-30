#!/usr/bin/env python3
"""Build a static visual pack from a verified, local Listening Room checkout."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
REVISION = '638879e87cd2c13252ab6f7f03193d554a687abb'
SOURCE = {
    'pixel_catalogue.py': 'ba564a972e44fb63b83fc52130bb7a205649568f771be5e0c75b2ed74c5be756',
    'pixel_scene.py': '7e7c36ccb6571a7993fffb937ea394cd9b100710364d78314a63cfee6884a615',
    'pixel_timeline.py': '9cf7316fbda998b8f4273b973a1f78a41fd14f014da98cb9ef7c3e8fa1ea1c8b',
    'pixel_world.py': '454d7d6136d0320ad9093cbbec1f5e24d15a8ca9a3a6614ab2091a87a3c71ae8',
    'scene_artwork.py': '9fd931a553fef148276b0a4633885115a1a98913e363b12113ca82beb50655f7',
}
ART = {
    'talvisatama': {
        'plate.png': 'bd2172cf13791c889e9d98c3264d9204dd15db0c10c95960760bef2d502f0051',
        'scene.json': '879a53f1643d818d43cf3542ea449c6ce69e54d7d64909922d8586fae97cfb38',
        'world.json': '0137197b365a95a6d3b1d031bf55d3c110f7bb07fe70d63ea483692d32c4d4d5',
    },
    'kipinakoski': {
        'plate.png': '4992a488fe5ee0b3cefb60ebd41a7a0029d6f4f2cfaaed4d33c8b351f98508ee',
        'scene.json': 'a97aebde79a214d760d68bbc4a9b6bca23f14f516585b905dd47a9439bb7547b',
        'world.json': '77f46e98a9f3e79c8b457a56a3bcc6b6ca3cec7332ad2ce997f02c053bb9f22d',
    },
}


def stage(source, stage_dir, name):
    """Copy only pinned bytes. Ignore checkout-local imports, caches and user edits."""
    expected = {**SOURCE, **{'pixel_scenes/' + name + '/' + p: h for p, h in ART[name].items()}}
    for path, digest in expected.items():
        src = source / 'src' / path
        if not src.is_file() or src.stat().st_size > 2_000_000:
            raise SystemExit(f'Expected {src} at Listening Room {REVISION}')
        data = src.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise SystemExit(f'Unexpected bytes in {src}. Use a clean checkout at {REVISION}.')
        dst = stage_dir / path
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(data)


def run(source, name, mode, target, *extra):
    with tempfile.TemporaryDirectory(prefix='phasepaint-harbour-') as tmp:
        stage(source, Path(tmp), name)
        subprocess.run([sys.executable, '-I', '-B', str(ROOT / 'bridge.py'), tmp, name,
                        mode, str(target), *map(str, extra)], check=True)


def build(source, name):
    directory = ROOT / 'packs'
    directory.mkdir(exist_ok=True)
    target = directory / (name + '.harbour.gz')
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        raw = Path(tmp) / 'data.bin'
        run(source, name, 'build', raw)
        data = raw.read_bytes()
        if not 0 < len(data) <= 8 * 1024 * 1024:
            raise SystemExit('Unexpected decoded pack size')
        digest = hashlib.sha256(data).hexdigest()
        # The same allowlist guards both the build and the published runtime.
        if f"{name}: '{digest}'" not in (ROOT / 'harbour.mjs').read_text(encoding='utf-8'):
            raise SystemExit(
                f'{name} has unexpected decoded SHA-256 {digest}. '
                'Rebuild with Python 3.12, NumPy 2.3.5 and Pillow 13.0.0. '
                'Pillow 11.1.0 produces a different waterfall mask. '
                'The previous pack has been preserved.')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        if len(compressed) > 2 * 1024 * 1024:
            raise SystemExit('Compressed pack exceeds 2 MiB')
        pending = Path(tmp) / 'data.gz'
        pending.write_bytes(compressed)
        pending.replace(target)
        print(json.dumps(dict(scene=name, bytes=len(compressed), decoded=len(data),
                              sha256=digest)), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path,
                        help=f'Listening Room root at revision {REVISION}')
    parser.add_argument('--only', choices=ART, help='Build just this scene')
    args = parser.parse_args()
    for scene in [args.only] if args.only else ART:
        build(args.source, scene)
