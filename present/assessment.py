"""Rebuild or verify the assessment kit for this revision. Requires Node 24 and Poppler."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
PREFIX = 'Phasepaint-present/'
PDF = 'Hold-the-sea-still.pdf'
GUIDE = 'START HERE.txt'
SUMS = 'SHA256SUMS'


def build(directory):
    subprocess.run(['node', 'pack.mjs', directory], cwd=HERE, check=True, stdout=subprocess.DEVNULL)
    files = {path.name: path.read_bytes() for path in directory.iterdir()}
    files['FORMAT.md'] = (HERE / 'FORMAT.md').read_bytes()
    files['LICENSE'] = (HERE.parent / 'LICENSE').read_bytes()
    return files


def finish(files, revision, pdf):
    files[PDF] = pdf
    files[GUIDE] = (HERE / 'start.txt').read_bytes().replace(b'@COMMIT@', revision)
    files[SUMS] = ''.join(f'{sha256(data).hexdigest()}  {name}\n'
                          for name, data in sorted(files.items())).encode()
    return files


def archive(files):
    buffer = BytesIO()
    with ZipFile(buffer, 'w') as kit:
        for name, data in sorted(files.items()):
            info = ZipInfo(PREFIX + name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            kit.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    return buffer.getvalue()


def verify(data, expected):
    with ZipFile(BytesIO(data)) as kit:
        names = [PREFIX + name for name in sorted([*expected, GUIDE, PDF, SUMS])]
        if sorted(kit.namelist()) != names or any(i.file_size > 4_000_000 for i in kit.infolist()):
            raise ValueError('Unexpected, duplicate, missing or oversized file')
        guide = kit.read(PREFIX + GUIDE)
        match = re.search(rb'generated from ([0-9a-f]{40})\.', guide)
        if not match:
            raise ValueError('Missing source revision')
        pdf = kit.read(PREFIX + PDF)
        for name, payload in finish(expected.copy(), match[1], pdf).items():
            if kit.read(PREFIX + name) != payload:
                raise ValueError('File differs from the build or manifest: ' + name)
        subprocess.run(['node', 'handout-check.mjs', '--verify'], cwd=HERE, check=True, input=pdf)
        print(f'{len(names)} files verified, guide references {match[1].decode()}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('--verify', action='store_true', help='check an existing kit without writing to it')
    args = parser.parse_args()
    with TemporaryDirectory(prefix='phasepaint-assessment-') as tmp:
        directory = Path(tmp)
        files = build(directory)
        if args.verify:
            data = args.path.read_bytes()
        else:
            rev = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=HERE).strip()
            subprocess.run(['node', 'handout-check.mjs', directory / PDF], cwd=HERE, check=True)
            data = archive(finish(files.copy(), rev, (directory / PDF).read_bytes()))
        verify(data, files)
        if not args.verify:
            with args.path.open('xb') as output:
                output.write(data)
        print(f'{sha256(data).hexdigest()}  {args.path}')


if __name__ == '__main__':
    main()
