"""Publish an immutable Life edition or install one into a native Blood cache."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from http.client import HTTPException
from urllib.parse import urljoin, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler
import zlib

from lfd import LIMIT, WIRE, inflate, require, transform
from revision import digest, make, read, restore

MANIFEST = 16384
PIN = re.compile('[0-9a-f]{64}')
NAME = re.compile('[a-z0-9][a-z0-9_-]{0,62}')


def describe(blob):
    return dict(bytes=len(blob), sha256=digest(blob).hex())


def validate(doc):
    def pin(s):
        return isinstance(s,str) and PIN.fullmatch(s)
    def asset(item, limit):
        return (isinstance(item,dict) and type(item.get('bytes')) is int
                and 0 < item['bytes'] <= limit and pin(item.get('sha256')))
    require(isinstance(doc,dict) and doc.get('schema') == 'Life1'
            and isinstance(doc.get('version'),str) and NAME.fullmatch(doc['version'])
            and asset(doc.get('full'),WIRE) and asset(doc.get('raw'),LIMIT)
            and doc['raw']['bytes'] >= 32 and doc['raw']['bytes']%4 == 0
            and isinstance(doc.get('patches'),list) and len(doc['patches']) <= 8,
            'Invalid manifest')
    for item in doc['patches']:
        require(asset(item,doc['full']['bytes']-1) and pin(item.get('base'))
                and pin(item.get('baseRaw')), 'Invalid patch descriptor')


def publish(root, version, path, bases):
    require(NAME.fullmatch(version) and len(bases)<=8, 'Invalid version or too many bases')
    new = read(path)
    raw = inflate(new)
    transform(raw,decode=raw[:4]==b'LFD1')
    doc = dict(schema='Life1',version=version,full=describe(new),raw=describe(raw),patches=[])
    files = {'demo.qfp.gz':new}
    for path in bases:
        base = read(path)
        old = inflate(base)
        if old == raw:
            continue
        try:
            patch = make(base,new)
        except ValueError as exc:
            if str(exc).startswith(('Unsupported gzip', 'Oversize patch')):
                continue
            raise
        name = digest(patch).hex()+'.lfr'
        if len(patch) < len(new) and name not in files:
            files[name] = patch
            doc['patches'].append(dict(**describe(patch),base=digest(base).hex(),baseRaw=digest(old).hex()))
    doc['patches'].sort(key=lambda row:row['bytes'])
    validate(doc)
    manifest = json.dumps(doc,sort_keys=True,separators=(',',':')).encode()
    dest = root/version
    dest.mkdir(parents=True,exist_ok=False)
    for name, data in files.items():
        (dest/name).write_bytes(data)
    # A reader cannot discover a new edition before all assets are present.
    atomic(dest/'edition.json',manifest)
    return digest(manifest).hex()


def atomic(path, data):
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as stage:
        tmp = Path(stage)/'new'
        tmp.write_bytes(data)
        tmp.replace(path)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None


def install(url, pin, cache, player):
    address = urlsplit(url)
    require(address.scheme=='https' or address.scheme=='http' and
            address.hostname in ('localhost','127.0.0.1','::1'), 'Use HTTPS or loopback')
    require(PIN.fullmatch(pin), 'Invalid manifest pin')
    requests = []
    def fetch(name, expected, limit):
        receipt = dict(file=name or 'edition.json',bytes=0)
        requests.append(receipt)
        with build_opener(NoRedirect).open(urljoin(url,name),timeout=15) as result:
            require(result.status==200, 'Incomplete response')
            data = result.read(limit+1)
            receipt['bytes'] = len(data)
        require(len(data)<=limit and digest(data).hex()==expected, 'Invalid download')
        return data

    def cached(path, expected, limit):
        try:
            with path.open('rb') as f:
                data = f.read(limit+1)
        except FileNotFoundError:
            return None
        return data if len(data)<=limit and digest(data).hex()==expected else None

    manifest_path = cache/'manifests'/pin
    manifest = cached(manifest_path,pin,MANIFEST)
    cache_manifest = manifest is None
    if cache_manifest:
        manifest = fetch('',pin,MANIFEST)
    doc = json.loads(manifest)
    validate(doc)
    full = doc['full']
    output = cache/'packs'/full['sha256']/'demo.qfp.gz'
    data = cached(output,full['sha256'],full['bytes'])
    mode = 'cache'
    fallback = False
    if data is None:
        for patch in doc['patches']:
            base = cached(cache/'packs'/patch['base']/'demo.qfp.gz',patch['base'],WIRE)
            if base is None:
                continue
            try:
                payload = fetch(patch['sha256']+'.lfr',patch['sha256'],patch['bytes'])
                require(len(payload)==patch['bytes'], 'Incorrect patch size')
                data = restore(base,payload,bytes.fromhex(patch['sha256']))
                require(describe(data)==full,'Unexpected revision')
                mode = 'patch'
            except (OSError,HTTPException,ValueError,zlib.error):
                data = None
                fallback = True
            break
    if data is None:
        data = fetch('demo.qfp.gz',full['sha256'],full['bytes'])
        mode = 'full'
    require(describe(data)==full and describe(inflate(data))==doc['raw'],'Wrong edition')
    # Validate exactly these bytes in an isolated native player before
    # exposing a new directory. No event delivery or desktop presentation.
    with tempfile.TemporaryDirectory() as work:
        (Path(work)/'demo.qfp.gz').write_bytes(data)
        result = subprocess.run([player,'--sample-stream','demo','1','0','0','1','1'],
                                input=bytes(8),capture_output=True,timeout=30,
                                env=dict(os.environ,PP_PACK_DIR=work,PP_EVENT_LOG=''))
        require(result.returncode==0 and len(result.stdout)==4,'Blood rejected edition')
    if mode!='cache':
        atomic(output,data)
    if cache_manifest:
        atomic(manifest_path,manifest)
    return dict(version=doc['version'],mode=mode,fallback=fallback,requests=requests,
                bytes=sum(r['bytes'] for r in requests),path=str(output))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command',required=True)
    p = commands.add_parser('publish')
    p.add_argument('root',type=Path)
    p.add_argument('version')
    p.add_argument('pack',type=Path)
    p.add_argument('--base',action='append',type=Path,default=[])
    p = commands.add_parser('install')
    p.add_argument('url')
    p.add_argument('pin')
    p.add_argument('cache',type=Path)
    p.add_argument('--player',default=os.getenv('PLAYER','phasepaint'))
    args = parser.parse_args()
    try:
        if args.command=='publish':
            print(publish(args.root,args.version,args.pack,args.base))
        else:
            print(json.dumps(install(args.url,args.pin,args.cache,args.player)))
    except (ValueError,OSError,HTTPException,zlib.error,subprocess.TimeoutExpired) as exc:
        parser.error(str(exc))
