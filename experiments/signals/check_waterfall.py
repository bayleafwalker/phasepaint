"""Review a locally supplied camera shot. No download or retained media."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from reel import validate_marks

HERE = Path(__file__).resolve().parent


def run(source, player, work, start=0):
    def reel(*args):
        return subprocess.check_output([sys.executable,HERE/'reel.py',*args],cwd=work,text=True)

    def evaluate(name):
        reel('review',name+'.html',name+'.json')
        scores = json.loads((work/(name+'.json')).read_text())
        stats = json.loads(reel('native',name+'.html',name+'.qfp.gz','--player',player))
        print(json.dumps(dict(profile=name,start=start,bytes=stats['bytes'],tracks=stats['tracks'],
              change={m['name']:m['changeRMSE'] for m in scores['marks']})),flush=True)
        return scores

    assert hashlib.sha256(source.read_bytes()).hexdigest()==(
        '139dd598202a51685835b024644f2738760aa5dd8c556d3ce7da82fa6f47322c')
    for rect in [[-1,0,1,1],[0,0,321,180],[0,0,True,1]]:
        try:
            validate_marks([dict(name='sky',intent='still',rect=rect)],320,180)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted invalid landmark')
    common = ['--start',str(start),'--width','320','--ms','3200','--marks',HERE/'waterfall.json']
    reel('import',source,'default.html',*common)
    detailed = evaluate('default')
    reel('import',source,'compact.html',*common,'--penalty','24','--curves','16')
    compact = evaluate('compact')
    subprocess.run(['node',HERE/'check_marks.cjs',work],check=True)
    repair = evaluate('repair')
    assert detailed['rgbSHA256']==compact['rgbSHA256']==repair['rgbSHA256']
    def falling(report):
        return next(m for m in report['marks'] if m['name']=='Falling water')
    assert falling(repair)['changeRMSE'] < falling(compact)['changeRMSE']
    assert falling(detailed)['sourceMotion'] > 0
    assert falling(detailed)['worst'] is None
    assert falling(compact)['worst'] is not None
    for old,new in zip(compact['marks'],repair['marks']):
        if old['name']!='Falling water':
            assert old==new, 'repair affected a different landmark'
    assert all(m['editedMotion']==0 for m in compact['marks'] if m['intent']=='still')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('player',type=Path)
    parser.add_argument('--windows',action='store_true',help='include 4 s and 9 s starts')
    args = parser.parse_args()
    for start in ([0,4000,9000] if args.windows else [0]):
        with tempfile.TemporaryDirectory() as work:
            run(args.source.resolve(),args.player.resolve(),Path(work),start)
