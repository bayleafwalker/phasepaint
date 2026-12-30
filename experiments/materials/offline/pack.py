"""A repeatable ZIP of named build products. Never walk the source tree."""
import os
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

folder = Path(sys.argv[1]).resolve(strict=True)
names = sorted(sys.argv[2:])
if not names or len(set(names)) != len(names):
    raise ValueError("Supply unique filenames")
target = folder.parent / (folder.name + ".zip")
with tempfile.NamedTemporaryFile(dir=folder.parent, delete=False) as temp:
    tmp = Path(temp.name)
try:
    with ZipFile(tmp, "w") as archive:
        for name in names:
            path = folder / name
            if (Path(name).name != name or "\\" in name or path.is_symlink()
                    or not path.is_file() or path.resolve().parent != folder):
                raise ValueError("Only ordinary files at the workshop root are supported")
            info = ZipInfo(folder.name + "/" + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(tmp) as archive:
        if archive.testzip() is not None:
            raise ValueError("Archive check failed")
    os.replace(tmp, target)
finally:
    tmp.unlink(missing_ok=True)
print(target, target.stat().st_size, "bytes")
