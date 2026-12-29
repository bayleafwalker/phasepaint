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


def run(source, player, work):
    def reel(*args):
        return subprocess.check_output([sys.executable,HERE/'reel.py',*args],cwd=work,text=True)

    def evaluate(name):
        reel('review',name+'.html',name+'.json')
        scores = json.loads((work/(name+'.json')).read_text())
        stats = json.loads(reel('native',name+'.html',name+'.qfp.gz','--player',player))
        print(json.dumps(dict(profile=name,bytes=stats['bytes'],tracks=stats['tracks'],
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
    common = ['--width','320','--ms','3200','--marks',HERE/'waterfall.json']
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
    assert all(m['editedMotion']==0 for m in compact['marks'] if m['intent']=='still')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('player',type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        run(args.source.resolve(),args.player.resolve(),Path(work))
