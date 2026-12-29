"""Assemble linked evidence. Do not equate any fixed CRF with human preference."""
import argparse
import json
from itertools import accumulate
from math import isfinite
from pathlib import Path
from minute import PROFILES,inspect,digest,N,TAG,REFERENCE
from score_minute import scores


def read(path):
    return json.loads(path.read_text())


def visit(report,identity,poster,filename):
    record=read(report)
    if (record['sha256']!=identity or record['poster']!=poster
        or record['file']!=filename or not record['browser']):
        raise ValueError(f'Wrong visit {report}')
    rows=record['samples']
    if [r['s'] for r in rows]!=[5,15,30,60]:raise ValueError('Missing visit checkpoints')
    counts=['bytes','requests','callbacks']
    if filename!='print':counts+=['dropped','decoded']
    for r in rows:
        if (r['width']!=3840 or r.get('error')
            or any(type(r[k]) is not int or r[k]<0 for k in counts)
            or not r['bytes'] or not r['requests'] or r['callbacks']<2
            or not all(isfinite(r[k]) for k in ['motion','first','now','seconds'])
            or not 0<r['first']<=r['motion']<=r['now'] or not 0<=r['seconds']<=60
            or any(r[k]!=rows[0][k] for k in ['first','motion'])
            or (filename!='print' and not r['dropped']<r['decoded'])):
            raise ValueError(f'Invalid playback {report}')
    for a,b in zip(rows,rows[1:]):
        if any(a[k]>b[k] for k in counts+['now','seconds']):
            raise ValueError(f'Falling playback counters {report}')
    return record


def delivery(painting,video,sizes):
    """Separate PTS-ordered payload from bytes observed by the wall clock."""
    if len(sizes)!=N or any(type(n) is not int or n<=0 for n in sizes):
        raise ValueError('Invalid packet sizes')
    if video and painting['browser']!=video['browser']:
        raise ValueError('Different browser builds')
    print_rows=painting['samples']
    budget=print_rows[-1]['bytes']
    cumulative=list(accumulate(sizes))
    frame=next((i for i,n in enumerate(cumulative) if n>budget),None)
    checkpoints=[]
    for i,base in enumerate(print_rows):
        s=base['s']
        observed=video['samples'][i]['bytes'] if video else None
        checkpoints.append(dict(seconds=s,packet_bytes=cumulative[s*60-1],
            print_body_bytes=base['bytes'],video_body_bytes=observed,
            body_delta_bytes=observed-base['bytes'] if video else None))
    return dict(first_packet_over_print_frame=frame,
                first_motion_delta_ms=round(video['samples'][0]['motion']-print_rows[0]['motion'],3) if video else None,
                checkpoints=checkpoints)


def collect(coverage,out,partial=False):
    result={}
    missing=[]
    for name in ['coalglow','rainlight']:
        site=coverage/name/'site'
        edition=digest(site/'edition.pt')
        poster=digest(site/'poster.webp')
        root=out/name
        master=read(root/'reference.json')
        if (master['inputs']['edition']!=edition or master['inputs']['tag']!=TAG
            or master['inputs']['options']!=REFERENCE or inspect(root/'reference.mp4','h264')!=master['media']):
            raise ValueError('Reference mismatch')
        print_visit=visit(root/'print.visit.json',edition,poster,'print')
        rows={}
        result[name]=dict(edition=edition,reference=master['media']['sha256'],print_visit=print_visit,renditions=rows)
        for codec,(ext,options,levels) in PROFILES.items():
            for level in levels:
                label=f'{codec}-{level}'
                path=root/f'{label}.{ext}'
                if not path.with_suffix('.json').exists():
                    missing.append(f'{name}/{label} encode')
                    continue
                meta=read(path.with_suffix('.json'))
                sizes=[]
                if (meta['inputs']['edition']!=edition or meta['inputs']['source']!=master['media']['sha256']
                    or meta['inputs']['tag']!=TAG or meta['inputs']['options']!=[*options,'-crf',str(level)]
                    or inspect(path,codec,packet_sizes=sizes)!=meta['media']):raise ValueError(f'Invalid encode {path}')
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
                        row[key]=visit(file,meta['media']['sha256'],poster,path.name)
                row['delivery']=delivery(print_visit,row.get('visit'),sizes)
    if missing and not partial:raise ValueError(f'Unfinished controls {missing}')
    return dict(complete_technical_matrix=not missing,missing=missing,prints=result)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('coverage',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--partial',action='store_true')
    args=p.parse_args()
    print(json.dumps(collect(args.coverage,args.out,args.partial),indent=2,allow_nan=False))
