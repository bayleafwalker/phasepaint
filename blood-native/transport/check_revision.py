"""Measure revision delivery and compare the offline, native and Web readers."""
import argparse
import gzip
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

from revision import HEADER, LITERAL, MAX_OPS, OP, digest, inflate, make, read, require, restore
from lfd import convert

HERE = Path(__file__).resolve().parent
LIVING = HERE.parents[1]/'experiments/living'
TICKS = [0,1,71,288,2**53-1,0]


def failures(patch):
    body = zlib.decompress(patch)
    start = HEADER.size
    yield 'short', patch[:-1]
    yield 'extra', patch+b'x'
    yield 'duplicate', patch*2
    yield 'checksum', patch[:-1]+bytes([patch[-1]^128])
    yield 'short-header', zlib.compress(body[:118])
    yield 'short-operation', zlib.compress(body[:start+7])
    yield 'extra-operation', zlib.compress(body+b'x')
    yield 'short-literal', zlib.compress(body[:start]+OP.pack(LITERAL, 10)+b'x')
    for label, pos, value in [
        ('signature',0,0), ('oversize',4,33554436), ('misaligned',4,33), ('under',4,0),
        ('count',8,MAX_OPS+1), ('empty',8,0), ('wrong-base',12,0), ('wrong-target',44,0),
        ('recipe',108,255), ('copy-range',start,0xfffffffe), ('zero',start+4,0),
        ('overflow',start+4,0xffffffff)
    ]:
        bad = bytearray(body)
        struct.pack_into('<I', bad, pos, value)
        yield label, zlib.compress(bad)


def controls():
    for name in ['ferry/last-ferry','lifeblood/programs/north-mole','lifeblood/programs/reed-light']:
        plain = read(LIVING/(name+'.qfp.gz'))
        # Synthetic colour correction on the first layer.
        raw = bytearray(inflate(plain))
        clocks, _, events = struct.unpack_from('<III',raw,16)
        raw[4*(8+3*clocks+54*events)] ^= 7
        edited = gzip.compress(raw,compresslevel=6,mtime=0)
        if name.startswith('ferry'):
            yield 'plain', plain, edited
        yield name.split('/')[-1], convert(plain,'small'), convert(edited,'small')


def run(args, folder):
    entries = list(controls())
    if args.river:
        base, target = map(read,args.river)
        entries += [('river',base,target)]
    plan, evidence = [], {}
    for name, old, new in entries:
        base, target = inflate(old), inflate(new)
        patch = make(old,new)
        pin = digest(patch)
        packed = restore(old,patch,pin)
        require(new == packed and restore(old,patch,pin,repack=False) == target,
                'Reconstruction differs')
        require(len(patch)<len(new),'No saving on revision')
        for suffix, data in [('.base',base),('.target',target),('.target.gz',new),('.patch',patch)]:
            (folder/(name+suffix)).write_bytes(data)
        plan.append(dict(name=name,base=name+'.base',patch=name+'.patch',
                         target=name+'.target',sha256=pin.hex()))
        body = zlib.decompress(patch)
        count = HEADER.unpack_from(body)[2]
        row = dict(baseBytes=len(old),targetBytes=len(new),patchBytes=len(patch),
                   baseInflated=digest(base).hex(),targetInflated=digest(target).hex(),
                   targetGzip=digest(new).hex(),patch=pin.hex(),operations=count,
                   literalBytes=len(body)-HEADER.size-count*OP.size)
        if args.player:
            (folder/'demo.qfp.gz').write_bytes(packed)
            width,height = struct.unpack_from('<II',target,4)
            seq = subprocess.run([args.player,'--sample-stream','demo',str(len(TICKS)),
                                  '0','0',str(width),str(height)], timeout=30, check=True,
                                 input=struct.pack('<6Q',*TICKS),capture_output=True,
                                 env=dict(os.environ,PP_PACK_DIR=str(folder),PP_EVENT_LOG=''))
            require(len(seq.stdout) == width*height*4*len(TICKS),'Incomplete native frames')
            row['nativeFrames'] = digest(seq.stdout).hex()
        evidence[name] = row

    _,old,new = entries[1]
    patch = make(old,new)
    def reject(name, base, data, pin):
        try:
            restore(base,data,pin)
        except (ValueError,zlib.error):
            pass
        else:
            raise AssertionError('Python accepted '+name)
        filename = 'bad-'+name
        (folder/filename).write_bytes(data)
        plan.append(dict(name=name,base='last-ferry.'+('base' if base==old else 'target'),
                         patch=filename,sha256=pin.hex()))

    reject('stale',new,patch,digest(patch))
    reject('unpinned',old,patch,bytes(32))
    for label, data in failures(patch):
        # Recompute the outer pin to exercise inner checks independently.
        reject(label,old,data,digest(data))
    damaged = bytearray(zlib.decompress(patch))
    damaged[76] ^= 1
    bad = zlib.compress(damaged)
    try:
        restore(old,bad,digest(bad))
    except ValueError as exc:
        require('Gzip differs' in str(exc),'Expected repack digest rejection')
    else:
        raise AssertionError('Accepted mistyped gzip digest')
    # Demonstrate the full-pack fallback.
    unrelated = make(entries[2][1],old)
    require(len(unrelated)>=len(old),'Update fallback control changed')
    (folder/'plan.json').write_text(json.dumps(plan))
    reader = json.loads(subprocess.check_output(['node',HERE/'revision-check.mjs',folder],timeout=120))
    for name, row in evidence.items():
        timing = reader['timings'][name]
        if args.player:
            require(row['nativeFrames']==timing['frames'],'Different native and Wasm frames')
        row['readerMs'] = timing['samples']
    return dict(reader=reader['version'],zlib=zlib.ZLIB_RUNTIME_VERSION,edits=evidence,
                rejectedByBoth=len(plan)-len(entries),fallback=dict(full=len(old),patch=len(unrelated)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player',default=os.getenv('PLAYER'))
    parser.add_argument('--river', type=Path, nargs=2, metavar=('BASE','EDIT'))
    options = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        print(json.dumps(run(options,Path(work)),indent=2))
