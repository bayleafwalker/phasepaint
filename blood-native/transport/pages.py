"""Compile one Life painting to independent, seekable groups of poses."""
import argparse
import json
from pathlib import Path
import zlib

from delivery import atomic, describe
from lfd import WIRE, inflate, require, transform
from revision import digest, read, segments


def member(raw):
    options = []
    for strategy in (zlib.Z_DEFAULT_STRATEGY,zlib.Z_FILTERED):
        encoder = zlib.compressobj(9,zlib.DEFLATED,31,8,strategy)
        options.append(encoder.compress(raw)+encoder.flush())
    return min(options,key=len)


def compile_pages(blob, step):
    raw = inflate(blob)
    transform(raw,decode=raw[:4]==b'LFD1')
    if step is None:
        # Keep about one second per page, but even a 1 Hz player may
        # address 4096 poses directly. Preserve the manifest's 384-page cap.
        words = memoryview(raw).cast('I')
        step = min(384, words[3])
        at = 8 + 3*words[4] + 54*words[6]
        for _ in range(words[5]):
            count = words[at+2]
            step = max(step, (count+383)//384)
            at = words[at+3+count]
    require(type(step) is int and 1<=step<=384,'Expected 1..384 poses per group')
    # Preserve the exact header and each layer's first absolute index.
    # Encode subsequent ends as word counts to avoid shipping large,
    # nearly identical offsets. Every pose has a known size at startup.
    index = bytearray()
    groups = []
    for key,(a,b) in segments(raw):
        if len(key)==1:
            section = bytearray(raw[a:b])
            if key!=('header',):
                words = memoryview(section).cast('I')
                for i in reversed(range(4,len(words))):
                    words[i] -= words[i-1]
            index += section
        else:
            group = key[1]//step
            if group==len(groups):
                groups.append(bytearray())
            groups[group] += raw[a:b]
    require(len(groups)<=384,'Too many groups, increase the pose step')
    groups[0][:0] = index
    require(sum(map(len,groups))==len(raw),'Lost pose bytes')
    manifest = dict(schema='LifePages1',step=step,index=len(index),raw=describe(raw),groups=[])
    payloads = []
    for chunk in groups:
        data = member(chunk)
        require(len(data)<=WIRE and inflate(data)==chunk,'Invalid group compression')
        payloads.append(data)
        manifest['groups'].append(dict(**describe(data),rawBytes=len(chunk)))
    manifest = json.dumps(manifest,separators=(',',':'),sort_keys=True).encode()
    require(len(manifest)<=65536,'Oversize page manifest')
    return manifest,payloads


def publish_pages(path,folder,step=None):
    blob = read(path)
    info,groups = compile_pages(blob,step)
    folder.mkdir(parents=True,exist_ok=False)
    for i,chunk in enumerate(groups):
        (folder/f'{i}.gz').write_bytes(chunk)
    atomic(folder/'pages.json',info)
    return digest(info).hex()


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--step',type=int)
    args = parser.parse_args()
    try:
        print(publish_pages(args.input,args.output,args.step))
    except (ValueError,OSError,zlib.error) as exc:
        parser.error(str(exc))
