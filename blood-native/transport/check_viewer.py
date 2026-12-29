"""Verify the paged local viewer against native Blood. Expects a waterfall braid."""
import argparse
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import struct
import subprocess
import threading

from lfd import inflate, require
from revision import digest, read
from viewer import HERE, Viewer, ThreadingHTTPServer, resources


def references(pack,player):
    raw=inflate(read(pack))
    words=memoryview(raw).cast('I')
    w,h,hz,clocks=words[1:5]
    require(hz==12 and clocks>=2 and words[8]>72,'Use a 12 Hz multi-current braid')
    require(pack.name=='demo.qfp.gz','Name the test pack demo.qfp.gz')
    env=dict(os.environ,PP_PACK_DIR=str(pack.resolve().parent),PP_EVENT_LOG='')
    def run(*args,body=b''):
        frame=subprocess.check_output([player,*map(str,args)],env=env,input=body,timeout=60)
        require(len(frame)==w*h*4,'Wrong native crop')
        return digest(frame).hex()
    result={}
    for t in (0,1,24,36,37,48,71,86400*45*hz+71):
        result[str(t)]=run('--sample-stream','demo',1,0,0,w,h,body=struct.pack('<Q',t))
    def pose(id,base,pins):
        values=[]
        for i in range(clocks):
            d,s,o=words[8+i*3:11+i*3]
            values+=[pins.get(i,(base*s+o)%d),d]
        result[id]=run('--draw-phases','demo',*values)
    pose('hold',36,{0:65})
    pose('still',37,{0:65})
    pose('solo',37,{0:65,1:38})
    result['light']=run('--flow-stream','demo',1,71,75,120,body=struct.pack('<Q',(71*1000+hz-1)//hz))
    return dict(pixels=result,width=w,height=h)


def exercise(args):
    with ThreadingHTTPServer(('127.0.0.1',0),Viewer) as server:
        server.files=resources(args.pack,cache_bytes=args.cache_bytes)
        refs=references(args.pack,args.player)
        refs['assets']={key.rsplit('/',1)[1]:len(body) for key,(_,body) in server.files.items()}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            for path,headers,code in [
                ('/demo.qfp.gz',{},404),('/../viewer.py',{},404),('/pages.json',{},404),
                ('/',{'Host':'example.org'},403),('/',{'Origin':'https://example.org'},403),
                ('/',{'Sec-Fetch-Site':'cross-site'},403)]:
                conn=HTTPConnection('127.0.0.1',server.server_port,timeout=5)
                conn.request('GET',path,headers=headers)
                response=conn.getresponse()
                require(response.status==code,'Unexpected loopback exposure')
                response.read()
                conn.close()
            subprocess.run(['node',HERE/'viewer-check.mjs','http://127.0.0.1:'+str(server.server_port)+'/',
                            args.screenshot or ''],input=json.dumps(refs).encode(),timeout=120,check=True)
        finally:
            server.shutdown()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack',type=Path)
    parser.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    parser.add_argument('--screenshot',help='Optional path prefix for local desktop and mobile captures')
    parser.add_argument('--cache-bytes',type=int,default=32<<20)
    exercise(parser.parse_args())
