"""Interleave serial and callback scheduling on the same display."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from summarize import summarize


def run(outputs):
    here=Path(__file__).resolve().parent
    probe=here/'probe.py'
    player=Path(os.environ['PLAYER']).resolve()
    pack=here.parents[1]/'experiments/living/ferry/last-ferry.qfp.gz'
    results=[]
    for repeat in range(3):
        for output in outputs:
            modes=['serial','callback','late']
            for mode in modes[repeat:]+modes[:repeat]:
                raw=subprocess.check_output([sys.executable,str(probe),'--output',output,
                                             '--count','132','--mode',mode],timeout=18)
                rows=json.loads(raw)
                if len(rows)!=132:
                    raise RuntimeError('Missing feedback records')
                entry=summarize(rows,output)
                print(output,mode,entry['presented'],entry['feedbackPerSecond'],file=sys.stderr)
                results.append(dict(repeat=repeat+1,mode=mode,**entry))
    return dict(playerSha256=sha256(player.read_bytes()).hexdigest(),
                packSha256=sha256(pack.read_bytes()).hexdigest(),
                width=160,height=80,runs=results)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('outputs',nargs='+')
    args=parser.parse_args()
    print(json.dumps(run(args.outputs),indent=2))
