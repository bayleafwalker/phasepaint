"""Replay a locally built corpus with the two standalone Linux distributions."""
from pathlib import Path
import argparse
import subprocess
import sys
import tarfile
import tempfile
import zipfile


def replay(kit, packages, grid_only=False):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        with zipfile.ZipFile(kit) as archive:
            archive.extractall(root)
        corpus = root / 'phasepaint-v2'
        for arch, prefix in [('x86_64', []), ('aarch64', ['qemu-aarch64'])]:
            with tarfile.open(packages / f'phasepaint-linux-{arch}-portable.tar.gz') as archive:
                archive.extract('bin/phasepaint-render', root / arch, filter='data')
            reader = root / arch / 'bin/phasepaint-render'
            if grid_only or (corpus/'check-grid.py').exists():
                print(arch, 'compact grids', flush=True)
                subprocess.run([sys.executable, '-B', corpus/'check-grid.py', *prefix, reader], check=True)
                subprocess.run([sys.executable, '-B', Path(__file__).with_name('grid-stream.py'),
                                corpus, *prefix, reader], check=True)
            if grid_only:
                continue
            subprocess.run([sys.executable, "-B", Path(__file__).with_name("stream.py"),
                            corpus, *prefix, reader], timeout=180, check=True)
            subprocess.run([sys.executable, '-B', Path(__file__).with_name('delta.py'),
                            corpus, '1', *prefix, reader], timeout=180, check=True)
            for mode, args in [('cameras', ['--request']), ('pixels', ['--request']),
                               ('frame', ['--inspect', '--from']),
                               ('playback', ['--inspect-playback', '--from']),
                               ('fit', ['--fit', '--from'])]:
                print(arch, mode, flush=True)
                extra = ['--output-bytes', '4096'] if mode == 'fit' else []
                subprocess.run([sys.executable, '-B', 'check.py', '--compare', mode, '--',
                                *prefix, reader, '{painting}', *args, '{request}', *extra],
                               cwd=corpus, check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kit', type=Path)
    parser.add_argument('--packages', type=Path, default=Path('sdk/native/out'))
    parser.add_argument('--grid-only', action='store_true')
    args = parser.parse_args()
    replay(args.kit, args.packages, args.grid_only)
