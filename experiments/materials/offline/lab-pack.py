"""Pack only the newly staged workshop. Verify every extracted byte."""
import os
from pathlib import Path
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(sys.argv[1]).resolve(strict=True)
target = root.with_suffix('.zip')
with tempfile.TemporaryDirectory(dir=root.parent) as tmp:
    pending = Path(tmp) / target.name
    with ZipFile(pending, 'w') as archive:
        for path in sorted(root.rglob('*')):
            if path.is_symlink() or not path.resolve().is_relative_to(root):
                raise ValueError(f'Unexpected workshop link {path}')
            if path.is_dir():
                continue
            if not path.is_file() or '\\' in path.name:
                raise ValueError(f'Unexpected workshop entry {path}')
            entry = ZipInfo(path.relative_to(root.parent).as_posix())
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(pending) as archive:
        for name in archive.namelist():
            if archive.read(name) != (root.parent / name).read_bytes():
                raise ValueError(f'Archive mismatch {name}')
    os.replace(pending, target)
print(target, target.stat().st_size, 'bytes')
