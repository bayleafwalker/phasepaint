"""Exact regional repair on the existing local camera control. Retain no media."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np
from reel import START, assemble, review

HERE = Path(__file__).resolve().parent


def run(source, player, work):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == (
        '139dd598202a51685835b024644f2738760aa5dd8c556d3ce7da82fa6f47322c')

    def reel(*args):
        return subprocess.check_output([sys.executable,HERE/'reel.py',*args],cwd=work,text=True)

    def read(name):
        return json.loads((work/(name+'.html')).read_text().split(START)[1].split('</script>')[0])

    reel('import',source,'compact.html','--width','320','--ms','3200',
         '--marks',HERE/'waterfall.json','--penalty','24','--curves','16')
    subprocess.run(['node',HERE/'check_detail.cjs',work],check=True)
    original=read('compact')
    before=assemble(original,False)[0]
    previous=float('inf')
    area=np.zeros(before.shape[1:3],bool)
    rect=next(m['rect'] for m in original['marks'] if m['name']=='Falling water')
    x,y,w,h=rect
    area[y:y+h,x:x+w]=True
    for level in [0,10,25,50,100]:
        file='detail'+str(level) if level else 'compact'
        doc=read(file)
        frames,_=assemble(doc,False)
        assert np.array_equal(before[:,~area],frames[:,~area]),'changed outside rectangle'
        mark=next(m for m in review(doc,frames)['marks'] if m['name']=='Falling water')
        assert mark['changeRMSE']<previous
        previous=mark['changeRMSE']
        public='player'+str(level) if level else 'original-player'
        exported=read(public)
        assert np.array_equal(assemble(exported,False)[0],frames)
        if level:
            hashes=json.loads((work/f'poses{level}.json').read_text())
            rgba=np.full((*frames.shape[:3],4),255,np.uint8)
            rgba[:,:,:,:3]=frames
            assert hashes==[hashlib.sha256(f.tobytes()).hexdigest() for f in rgba]
        stats=json.loads(reel('native',public+'.html',public+'.qfp.gz','--player',player))
        print(json.dumps(dict(level=level,bytes=stats['bytes'],tracks=stats['tracks'],
              browser=(work/(public+'.html')).stat().st_size,change=previous,
              restored=sum(len(r.get('detail',[])) for r in doc['regions']))),flush=True)
    assert previous==0
    row=next(r for r in exported['regions'] if r.get('detail'))
    for field,bad in [('detail',[-1]),('detail',[True]),('detail',[0,0]),('repair','AQID')]:
        old=row[field]
        row[field]=bad
        try:
            assemble(exported)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted damaged '+field)
        row[field]=old


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('player',type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        run(args.source.resolve(),args.player.resolve(),Path(work))
