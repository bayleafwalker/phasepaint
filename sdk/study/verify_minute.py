"""Consume complete local encodes while the subsequent jobs are encoding."""
from pathlib import Path
import argparse
import time
import json
from minute import PROFILES,inspect
from score_minute import compare
from decode_minute import verify


def verify_all(root, follow=False):
    for i in [0,1]:
        for codec,(ext,_,levels) in PROFILES.items():
            for name in ['coalglow','rainlight']:
                dst=root/name
                path=dst/f'{codec}-{levels[i]}.{ext}'
                stamp=path.with_suffix('.json')
                while follow and not stamp.is_file():
                    log=root/'encode.log'
                    if log.exists() and 'Traceback (most recent call last)' in log.read_text():
                        raise RuntimeError('Producer stopped, inspect encode.log')
                    time.sleep(10)
                if follow:time.sleep(1)
                print('Checking',path,flush=True)
                meta=json.loads(stamp.read_text())
                if inspect(path,codec)!=meta['media']:raise ValueError('Different encoding')
                score=compare(dst,codec,levels[i])
                report=path.with_suffix('.decode.json')
                data=json.loads(report.read_text()) if report.exists() else {}
                if (data.get('media')!=meta['media']['sha256'] or data.get('frames')!=score['quality']['frames']
                    or data.get('mismatches')!=0):
                    verify(path,codec)
    print('Complete. All twelve encodes scored and checked on both decoders.',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('out',type=Path)
    p.add_argument('--follow',action='store_true')
    args=p.parse_args()
    verify_all(args.out,args.follow)
