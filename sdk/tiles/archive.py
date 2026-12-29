"""Package a local print, excluding the source and build intermediates."""
from pathlib import Path
import sys,zipfile
root=Path(sys.argv[1])
site=root/'site'
files='edition.pt edition.mjs gallery.mjs gallery-worker.mjs index.html hearth.css core.mjs program.mjs life.wasm host.mjs watch.mjs media/index.mjs LICENSE BLOOD-LICENSE.txt CREDIT.txt poster.webp'.split()+[f'{i}.pp' for i in range(9)]
if "data-ground" in (site/"index.html").read_text():files.append("ground.png")
if not all((site/f).stat().st_size>0 for f in files):raise ValueError('Empty file')
with zipfile.ZipFile(root/'static-site.zip','w',zipfile.ZIP_DEFLATED) as z:
    for f in files:z.write(site/f,f)
with zipfile.ZipFile(root/'static-site.zip') as z:
    assert z.testzip() is None
    print(len(files),'files',sum(f.file_size for f in z.infolist()),'bytes before ZIP')
