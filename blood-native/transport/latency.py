"""Run cold page layouts over a controlled loopback HTTP connection."""
import argparse
import json
from math import ceil
from statistics import median
from pathlib import Path
import subprocess
import threading
import time
from urllib.parse import urlsplit

from lfd import inflate, require
from navigation import routes, choose
from pages import compile_pages
from revision import digest, read
from viewer import HERE, Viewer, ThreadingHTTPServer, resources


class Link:
    """Independent delay per request, one shared body byte rate across streams."""
    def __init__(self,mbps,delay_ms):
        self.rate=mbps*125000
        self.delay=delay_ms/1000
        self.lock=threading.Lock()
        self.free=0

    def send(self,stream,body):
        for i in range(0,len(body),16384):
            chunk=body[i:i+16384]
            with self.lock:
                self.free=max(self.free,time.monotonic())+len(chunk)/self.rate
                end=self.free
            time.sleep(max(0,end-time.monotonic()))
            stream.write(chunk)


class Paced(Viewer):
    def end_headers(self):
        path=urlsplit(self.path).path
        self.link=self.server.links.get(path)
        if self.link:
            time.sleep(self.link.delay)
        super().end_headers()

    def write_body(self,body):
        if self.link:
            self.link.send(self.wfile,body)
        else:
            super().write_body(body)


def measure(pack,rounds):
    target=read(pack)
    profiles=[dict(mbps=6,delay=12),dict(mbps=36,delay=60)]
    with ThreadingHTTPServer(('127.0.0.1',0),Paced) as server:
        server.files=resources(pack,1)
        server.links={}
        server.files['/']=('text/html',b'<!doctype html><link rel="icon" href="data:,"><canvas></canvas>')
        # Warm the test harness and a separate reference only. The reader
        # receives a fresh private cache for every route and layout.
        prefix=next(k.split('/')[1] for k in server.files if k.endswith('/pages.json'))
        reference='/'+prefix+'/reference'
        server.files[reference]=('application/octet-stream',inflate(target))
        groups={s:compile_pages(target,s) for s in (1,4,12)}
        for index,profile in enumerate(profiles):
            link=Link(profile['mbps'],profile['delay'])
            profile['layouts']=[]
            for step,(info,parts) in groups.items():
                root=f'/{prefix}/{index}/{step}/'
                for name,body in [('pages.json',info)]+[(f'{i}.gz',b) for i,b in enumerate(parts)]:
                    server.files[root+name]=('application/octet-stream',body)
                    server.links[root+name]=link
                profile['layouts'].append(dict(step=step,url=root+'pages.json',pin=digest(info).hex()))
        data=dict(sha256=digest(target).hex(),reference=reference,routes=routes(),profiles=profiles,
                  cacheBytes=3200000,flow=[929,84],rounds=rounds)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            subprocess.run(['node',HERE/'latency.mjs',f'http://127.0.0.1:{server.server_port}/'],
                           input=json.dumps(data).encode(),timeout=rounds*240,check=True)
        finally:
            server.shutdown()


def score(run,report):
    """Match receipts before comparing end-to-end times against network estimates."""
    require(run['sha256']==report['sha256'] and run['flow']==report['flow'],'Wrong pack or clock')
    cache=run['cacheBytes']
    visits={}
    for row in run['measurements']:
        path=report['paths'][row['name']]
        step,policy=row['step'],row['policy']
        pair,=[p for p in path['pairs'] if p['cacheBytes']==cache and p['step']==step]
        stats=pair[policy]
        require(len(row['ready'])==path['visible'] and row['bytes']==stats['bytes']
                and row['requests']==stats['requests'] and row['waves']==stats['rounds'],
                'Route receipt mismatch')
        group=(row['mbps'],row['delay'],policy,step)
        key=(row['round'],row['name'])
        poses=visits.setdefault(group,{})
        require(key not in poses,'Duplicate visit')
        poses[key]=row
    require(visits and run['rounds']>0,'Missing browser measurements')
    result=[]
    for (mbps,delay,policy,step),poses in sorted(visits.items()):
        required={(i,name) for i in range(run['rounds']) for name in report['paths']}
        require(set(poses)==required,'Missing visit')
        stops=[ms for row in poses.values() for ms in row['ready']]
        ms=[round(sum(sum(poses[i,name]['ready']) for name in report['paths']),1)
            for i in range(run['rounds'])]
        link=choose(report['paths'],cache,policy,link=(mbps,delay))
        serial=choose(report['paths'],cache,policy,extra=125*mbps*delay)
        costs=[poses[0,name] for name in report['paths']]
        body=sum(row['bytes'] for row in costs)/(125*mbps)
        result.append(dict(mbps=mbps,delay=delay,policy=policy,step=step,totals=ms,
            medianMs=round(median(ms),1),p95Ms=sorted(stops)[ceil(len(stops)*.95)-1],
            firstByteMs=round(median(row['medianFirstByte'] for row in poses.values()),1),
            serialMs=round(body+delay*sum(row['requests'] for row in costs),1),
            parallelMs=round(body+delay*sum(row['waves'] for row in costs),1),
            serialPick=serial['step'],parallelPick=link['step']))
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack',type=Path)
    parser.add_argument('--rounds',type=int,choices=range(1,6),default=2)
    parser.add_argument('--compare',type=Path,help='Score a saved browser run against the navigation report given instead of a pack')
    args=parser.parse_args()
    if args.compare:
        print(json.dumps(score(json.loads(args.compare.read_text()),json.loads(args.pack.read_text())),indent=2))
    else:
        measure(args.pack,args.rounds)
