"""Compare the camera route with native Blood crops, Canvas calls and screenshots."""
import argparse
import json
import os
from pathlib import Path
import struct
import subprocess
import threading

from lfd import require, inflate
from revision import digest, read
from viewer import HERE, Viewer, ThreadingHTTPServer, resources
from costs import itinerary


def exercise(pack, report, player, step, cache):
    data = read(pack)
    require(pack.name=='demo.qfp.gz' and digest(data).hex()==report['sha256'], 'Expected measured demo.qfp.gz')
    row, = [r for r in report['pages'] if r['step']==step]
    route, = [r for r in row['routes'] if r['cacheBytes']==cache]
    require('minimum' not in route, 'Select a completed route')
    _,width,height,hz=struct.unpack_from('<4I',inflate(data))
    flow=route.get('flow')
    stops = itinerary([{k:s[k] for k in ('sample','rect','visible')} for s in route['stops']], inflate(data))
    env = dict(os.environ,PP_PACK_DIR=str(pack.resolve().parent),PP_EVENT_LOG='')
    for stop,receipt in zip(stops,route['stops']):
        if stop['visible']:
            x,y,w,h=stop['rect']
            tick=int(stop['sample'])
            if flow:
                stop['phases']=receipt['phases']
                whole=subprocess.check_output([player,'--flow-stream','demo','1',*map(str,flow)],
                    env=env,input=struct.pack('<Q',(tick*1000+hz-1)//hz),timeout=30)
                require(len(whole)==width*height*4,'Native flow length')
                frame=b''.join(whole[4*(j*width+x):4*(j*width+x+w)] for j in range(y,y+h))
            else:
                frame=subprocess.check_output([player,'--sample-stream','demo','1',*map(str,[x,y,w,h])],
                    env=env,input=struct.pack('<Q',tick),timeout=30)
            require(len(frame)==w*h*4,'Native crop length')
            stop['sha256']=digest(frame).hex()
        stop['upload']=receipt['upload']
    with ThreadingHTTPServer(('127.0.0.1',0),Viewer) as server:
        server.files=resources(pack,step,cache)
        server.files['/']=('text/html',b'<!doctype html><link rel="icon" href="data:,"><canvas></canvas>')
        manifest, = [k for k in server.files if k.endswith('/pages.json')]
        plan=dict(stops=stops,flow=flow,lookahead=route.get("lookahead",False),manifest=manifest,pin=digest(server.files[manifest][1]).hex(),
                  cacheBytes=cache,step=step,totals=route['totals'],sha256=report['sha256'])
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            subprocess.run(['node',HERE/'present-check.mjs',f'http://127.0.0.1:{server.server_port}/'],
                           input=json.dumps(plan).encode(),timeout=120,check=True)
        finally:
            server.shutdown()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack',type=Path)
    parser.add_argument('report',type=Path)
    parser.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    parser.add_argument('--step',type=int,default=4)
    parser.add_argument('--cache',type=int,default=1400000)
    args=parser.parse_args()
    exercise(args.pack,json.loads(args.report.read_text()),args.player,args.step,args.cache)
