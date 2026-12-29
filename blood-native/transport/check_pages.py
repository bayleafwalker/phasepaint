"""Cross-check paged browser rendering with native Blood over complete crops."""
import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile

from check_revision import HERE, controls
from delivery import describe
from lfd import inflate, require
from pages import compile_pages, member
from revision import digest, read


def case(name,source,folder,player,river):
    raw = inflate(source)
    width,height,_,clocks = struct.unpack_from('<4I',raw,4)
    step = 12 if river else 4
    info,payloads = compile_pages(source,step)
    desc = json.loads(info)
    edition = json.dumps(dict(schema='Life1',version='test',patches=[],raw=describe(raw),
                              full=describe(source))).encode()
    root = folder/name
    root.mkdir()
    (root/'pages.json').write_bytes(info)
    (root/'edition.json').write_bytes(edition)
    for i,chunk in enumerate(payloads):
        (root/f'{i}.gz').write_bytes(chunk)
    (root/'demo.qfp.gz').write_bytes(source)
    env = dict(os.environ,PP_PACK_DIR=str(root),PP_EVENT_LOG='')
    def run(*cmd,data=b''):
        return subprocess.check_output([player,*map(str,cmd)],input=data,env=env,timeout=60)
    start = list(range(12))
    jumps = [12,25,70,0,142,146,209,383,384,2**53-1,0]
    ticks = start+jumps
    frames = run('--sample-stream','demo',len(ticks),0,0,width,height,
                 data=struct.pack(f'<{len(ticks)}Q',*ticks))
    size=width*height*4
    require(len(frames)==size*len(ticks),'Short native result')
    phases = [[-(i+1),clocks+2] for i in range(clocks)]
    supplied = run('--draw-phases','demo',*(v for pair in phases for v in pair))
    require(len(supplied)==size,'Short supplied-phase result')
    pins = {}
    if name=='last-ferry':
        def bad(label,data):
            (root/(label+'.json')).write_bytes(data)
            pins[label]=digest(data).hex()
        changed = json.loads(info)
        changed['groups'][0]['rawBytes'] = 1<<31
        bad('oversize',json.dumps(changed).encode())
        changed=json.loads(info)
        changed['raw']['sha256']='0'*64
        bad('wrong',json.dumps(changed).encode())
        badraw=bytearray(inflate(payloads[0]))
        head=8+3*clocks+54*struct.unpack_from('<I',raw,24)[0]
        struct.pack_into('<I',badraw,(head+3)*4,0xffffffff)
        corrupt = member(badraw)
        changed=json.loads(info)
        changed['groups'][0].update(bytes=len(corrupt),sha256=digest(corrupt).hex())
        (root/'bad-index').write_bytes(corrupt)
        bad('index',json.dumps(changed).encode())
    return dict(name=name,pin=digest(info).hex(),edition=digest(edition).hex(),step=step,groups=len(payloads),
                fullBytes=len(source),manifestBytes=len(info),rawBytes=len(raw),river=river,
                start=start,jumps=jumps,phases=phases,supplied=digest(supplied).hex(),
                frames={t:digest(frames[i*size:(i+1)*size]).hex() for i,t in enumerate(ticks)},
                pins=pins,allBytes=len(info)+sum(map(len,payloads)),rawHash=desc['raw']['sha256'])


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    parser.add_argument('--river',nargs='*',type=Path,default=[])
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        root=Path(work)
        plan=[case(name,src,root,args.player,False) for name,src,_ in controls()]
        for i,path in enumerate(args.river):
            plan.append(case('river'+str(i),read(path),root,args.player,True))
        (root/'plan.json').write_text(json.dumps(plan))
        subprocess.run(['node',HERE/'pages-check.mjs',root],check=True,timeout=180)
