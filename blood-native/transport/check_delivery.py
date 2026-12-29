"""Loopback HTTP test of the browser and native delivery paths."""
import argparse
import gzip
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit

from check_revision import controls, HERE, LIVING
from delivery import describe, install, publish
from revision import digest, inflate, read, require


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        site = self.server
        body = site.files.get(path)
        if body is None:
            self.send_error(404)
            return
        if path.startswith('/editions/'):
            asset = path.split('/')[-1]
            kind = 'patch' if asset.endswith('.lfr') else 'full' if asset.endswith('.gz') else 'manifest'
            if kind in site.fault:
                body = body[:-1]+bytes([body[-1]^16])
            if kind=='patch' and site.fault=='missing':
                site.log.append((asset,0))
                self.send_response(404)
                self.send_header('Content-Length','0')
                self.end_headers()
                return
            site.log.append((asset,len(body)))
        self.send_response(200)
        self.send_header('Content-Type','text/javascript' if path.endswith('.mjs') else
                         'text/html' if path=='/' else 'application/octet-stream')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def fixture(args, folder):
    if args.river:
        old, new = args.river
    else:
        _, a, b = list(controls())[1]
        old, new = folder/'a',folder/'b'
        old.write_bytes(a)
        new.write_bytes(b)
    versions = [('other',LIVING/'lifeblood/programs/reed-light.qfp.gz',[]),
                ('old',old,[]),('new',new,[old])]
    files = {'/':b'<!doctype html><link rel="icon" href="data:,">'}
    for module in [HERE/'delivery.mjs',HERE/'revision.mjs',LIVING/'lifeblood/program.mjs',LIVING/'lifeblood/life.wasm']:
        files['/'+str(module.relative_to(HERE.parents[1]))] = module.read_bytes()
    pins = {}
    root = folder/'editions'
    for version, path, bases in versions:
        pins[version] = publish(root,version,path,bases)
    try:
        publish(root,'old',old,[])
    except FileExistsError:
        pass
    else:
        raise AssertionError('Mutable publication')
    for path in root.glob('*/*'):
        files['/editions/'+str(path.relative_to(root))] = path.read_bytes()
    invalid = bytearray(inflate(read(old)))
    invalid[4:8] = bytes(4)
    packed = gzip.compress(invalid,mtime=0)
    bad = dict(schema='Life1',version='bad',patches=[],raw=describe(invalid),full=describe(packed))
    files['/editions/bad/demo.qfp.gz'] = packed
    # Valid digests on a program with invalid geometry must still fail Blood.
    for name in ['bad','unsafe']:
        if name=='unsafe':
            bad['full']['bytes'] = 1<<30
        manifest = json.dumps(bad).encode()
        files['/editions/'+name+'/edition.json'] = manifest
        pins[name] = digest(manifest).hex()
    return files,pins


def exercise(site, folder, args, pins):
    origin = 'http://127.0.0.1:'+str(site.server_port)
    browser = subprocess.Popen(['node',HERE/'delivery-check.mjs',origin],text=True,
                               stdout=subprocess.PIPE,stdin=subprocess.PIPE)
    cache = folder/'native'
    native = {}
    events = {}
    def step(action, version='', expected='', fault=''):
        site.fault = fault
        site.log.clear()
        cmd = dict(action=action,version=version,pin=pins.get(version))
        browser.stdin.write(json.dumps(cmd)+'\n')
        browser.stdin.flush()
        line = browser.stdout.readline()
        require(line, 'Browser test failed')
        answer = json.loads(line)
        require('error' not in answer, str(answer))
        if action!='load':
            if action=='clear':
                for path in cache.glob('packs/*/demo.qfp.gz'):
                    path.unlink()
                for path in cache.glob('manifests/*'):
                    path.unlink()
            if action=='damage':
                Path(native[version]).write_bytes(b'damaged')
            return
        network = list(site.log)
        site.log.clear()
        try:
            row = install(origin+'/editions/'+version+'/edition.json',pins[version],cache,args.player)
            native[version] = row['path']
            require(Path(row['path']).read_bytes()==site.files['/editions/'+version+'/demo.qfp.gz'],'Wrong gzip')
        except ValueError as exc:
            row = dict(mode='rejected',reason=str(exc))
        require(network==site.log, f'Different HTTP transfers: {network} vs {site.log}')
        require(answer['mode']==row['mode']==expected, f'Expected {expected}: {answer} {row}')
        if expected!='rejected':
            for result in [answer,row]:
                require(network==[(r['file'],r['bytes']) for r in result['requests']], 'Receipt mismatch')
                require(result['bytes']==sum(size for _,size in network),'Wrong byte count')
                require(result['version']==version and result['fallback']==bool(fault in ('patch','missing')),
                        'Unexpected recovery')
            require(answer['persistent'],'Browser cache write failure')
        return dict(mode=expected,bytes=sum(size for _,size in network),requests=network)

    try:
        events['cold'] = step('load','old','full')
        events['warm'] = step('load','old','cache')
        events['upgrade'] = step('load','new','patch')
        events['newHit'] = step('load','new','cache')
        events['rollback'] = step('load','old','cache')
        step('damage','new')
        events['repair'] = step('load','new','patch')
        step('clear')
        events['missingBase'] = step('load','new','full')
        step('clear')
        step('load','other','full')
        events['unrelatedBase'] = step('load','new','full')
        for label,fault,expected in [('badBase','','full'),('badPatch','patch','full'),
                                     ('absentPatch','missing','full'),('badBoth','patch-full','rejected'),
                                     ('badManifest','manifest','rejected')]:
            step('clear')
            step('load','old','full')
            if label=='badBase':
                step('damage','old')
            events[label] = step('load','new',expected,fault)
            if label!='badBase':
                step('load','old','cache')
            if expected=='rejected':
                step('load','new','patch')
        events['invalidProgram'] = step('load','bad','rejected')
        events['invalidLength'] = step('load','unsafe','rejected')
        step('load','old','cache')
        return dict(browser=answer_version(browser),events=events,pins=pins)
    finally:
        browser.stdin.close()
        require(browser.wait(timeout=20)==0,'Browser harness failed')


def answer_version(browser):
    browser.stdin.write('{"action":"version"}\n')
    browser.stdin.flush()
    return json.loads(browser.stdout.readline())['version']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    parser.add_argument('--river',type=Path,nargs=2,metavar=('BASE','EDIT'))
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work, ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        server.files, pins = fixture(args,Path(work))
        server.log = []
        server.fault = ''
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            print(json.dumps(exercise(server,Path(work),args,pins),indent=2))
        finally:
            server.shutdown()
