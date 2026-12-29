"""Assemble linked evidence. Do not equate any fixed CRF with human preference."""
import argparse
import json
from pathlib import Path
from minute import PROFILES,inspect,digest,N
from score_minute import scores


def read(path):
    return json.loads(path.read_text())


def visit(report,identity,poster):
    record=read(report)
    if record['sha256']!=identity or record['poster']!=poster:
        raise ValueError(f'Wrong visit {report}')
    rows=record['samples']
    if [r['s'] for r in rows]!=[5,15,30,60]:raise ValueError('Missing visit checkpoints')
    if any(r['width']!=3840 or r.get('error') or r['callbacks']<2 or r['motion']<=0 for r in rows):
        raise ValueError('Invalid playback')
    if any(a['bytes']>b['bytes'] for a,b in zip(rows,rows[1:])):raise ValueError('Falling body bytes')
    return record


def collect(coverage,out,partial=False):
    result={}
    missing=[]
    for name in ['coalglow','rainlight']:
        site=coverage/name/'site'
        edition=digest(site/'edition.pt')
        poster=digest(site/'poster.webp')
        root=out/name
        master=read(root/'reference.json')
        if master['inputs']['edition']!=edition or inspect(root/'reference.mp4','h264')!=master['media']:
            raise ValueError('Reference mismatch')
        print_visit=visit(root/'print.visit.json',edition,poster)
        rows={}
        result[name]=dict(edition=edition,reference=master['media']['sha256'],print_visit=print_visit,renditions=rows)
        for codec,(ext,_,levels) in PROFILES.items():
            for level in levels:
                label=f'{codec}-{level}'
                path=root/f'{label}.{ext}'
                if not path.with_suffix('.json').exists():
                    missing.append(f'{name}/{label} encode')
                    continue
                meta=read(path.with_suffix('.json'))
                if (meta['inputs']['edition']!=edition or meta['inputs']['source']!=master['media']['sha256']
                    or inspect(path,codec)!=meta['media']):raise ValueError(f'Invalid encode {path}')
                row=rows[label]=dict(encode=meta)
                for key in ['score','decode','visit']:
                    file=path.with_suffix(f'.{key}.json')
                    if not file.exists():
                        missing.append(f'{name}/{label} {key}')
                        continue
                    data=read(file)
                    if key=='score':
                        quality=scores(path.with_suffix('.ssim').read_text(),path.with_suffix('.xpsnr').read_text())
                        if data['encode']!=meta or data['quality']!=quality:raise ValueError('Score mismatch')
                        row[key]=quality
                    if key=='decode':
                        if data['media']!=meta['media']['sha256'] or data['frames']!=N or data['mismatches']:
                            raise ValueError('Decode mismatch')
                        row[key]=data
                    if key=='visit':
                        row[key]=visit(file,meta['media']['sha256'],poster)
    if missing and not partial:raise ValueError(f'Unfinished controls {missing}')
    return dict(complete_technical_matrix=not missing,missing=missing,prints=result)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('coverage',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--partial',action='store_true')
    args=p.parse_args()
    print(json.dumps(collect(args.coverage,args.out,args.partial),indent=2,allow_nan=False))
