"""Fresh native processes must reproduce the same seven browser witnesses."""
import json
from hashlib import sha256
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import zlib
from PIL import Image
from offline import bookmark,unpack

root=Path(sys.argv[1]).resolve()
site=root/'site'
key='%08x'%zlib.crc32((site/'lamps.json').read_bytes())
cases=['0,3,-,15','617,3,-,15','3599,0,617,15','3599,0,617,7',
       f'https://unused.invalid/#v1.{key}.3599,1,617,6','3599,2,617,0','3599,3,-,15']
refs=json.loads((root/'reference.json').read_text())
for invalid in ['3600,3,-,15','1,4,0,0','#0,0,3600,0','123,0,-,16','🥶','#v1.00000000.1,3,-,15']:
    try: bookmark(invalid,key)
    except ValueError: continue
    raise AssertionError(invalid)
wire=(site/'0.pp').read_bytes()
size=int.from_bytes((site/'edition.pt').read_bytes()[16:20],'little')
for data,n in [(wire,size-1),(wire,size+1),(wire[:-1],size),(wire[:-1]+bytes([wire[-1]^1]),size)]:
    try: unpack(data,n)
    except ValueError: continue
    raise AssertionError('Bad package accepted')
with tempfile.TemporaryDirectory() as work:
    image=Path(work)/'frame.png'
    for case,ref in zip(cases,refs,strict=True):
        sp.run([sys.executable,'-B',Path(__file__).with_name('offline.py').resolve(),site,case,image],cwd=work,check=True)
        with Image.open(image) as actual:
            if actual.size!=(3840,2160) or sha256(actual.tobytes()).hexdigest()!=ref:
                raise AssertionError(case)
print('Seven fresh native bookmarks matched. Six bad fragments and four invalid payloads rejected.')
