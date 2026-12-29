"""One loopback browser at a time. Never reuse an earlier visit implicitly."""
import argparse
from pathlib import Path
import subprocess as sp
import time
from minute import PROFILES

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('sites',type=Path,help='directory containing coalglow and rainlight print directories')
    p.add_argument('out',type=Path)
    p.add_argument('--follow',action='store_true')
    p.add_argument('--video-only',action='store_true')
    p.add_argument('--resume',action='store_true')
    args=p.parse_args()
    variants=[] if args.video_only else ['print']
    variants.extend(f'{codec}-{levels[i]}.{ext}' for i in [0,1] for codec,(ext,_,levels) in PROFILES.items())
    for variant in variants:
        for name in ['coalglow','rainlight']:
            dst=args.out/name
            path=dst/variant
            report=path.with_suffix('.visit.json')
            if args.resume and report.exists():continue
            if variant!='print' and args.follow:
                while not path.with_suffix('.json').exists():
                    if 'Traceback (most recent call last)' in (args.out/'encode.log').read_text():
                        raise RuntimeError('Producer failed')
                    time.sleep(10)
            print('Visit',name,variant,flush=True)
            sp.run(['node',Path(__file__).with_name('visit-minute.mjs'),args.sites/('direct-'+name)/'site',
                    'print' if variant=='print' else path,report],check=True)
