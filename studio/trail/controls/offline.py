"""Reopen a Waymarks bookmark using only the static media and native Blood SDK."""
import argparse
import sys
import ctypes as C
import io
import json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'sdk' / 'bindings'))
from named import compact

import re
import struct
import zlib
from PIL import Image

W,H=1280,720
U=C.c_uint32
P=C.c_void_p
Z=C.c_size_t
class Rect(C.Structure):
    _fields_=[(k,C.c_uint64) for k in ('x','y','width','height')]
class Phase(C.Structure):
    _fields_=[('numerator',U),('denominator',U)]
class Request(C.Structure):
    _fields_=[('sample',C.c_uint64),('world',Rect),('w',U),('h',U),('phases',C.POINTER(Phase)),('count',U)]
class Target(C.Structure):
    _fields_=[('rgba',P),('capacity',Z),('stride',Z)]

def require(test,reason):
    if not test:
        raise ValueError(reason)

def asset(path,limit,crc=None):
    with path.open('rb') as f:
        data=f.read(limit+1)
    require(0<len(data)<=limit and (crc is None or zlib.crc32(data)==crc),path.name)
    return data

def png(path,crc,size):
    data=asset(path,32<<20,crc)
    with Image.open(io.BytesIO(data),formats=['PNG']) as image:
        require(image.size==size and image.mode=='RGB','Expected opaque RGB plate')
        return image.convert('RGBA')

def unpack(wire,size):
    require(32<=size<=32<<20 and len(wire)>=48 and
            struct.unpack_from('<4sIII',wire)==(b'PP01',len(wire),2,0),'Bad package')
    start=48
    for i,tag in enumerate([b'META',b'DATA']):
        name,offset,length,crc=struct.unpack_from('<4sIII',wire,16+i*16)
        require(name==tag and offset==start and length and (i or length<=8192),'Bad section')
        start+=length
        part=wire[offset:start]
        require(len(part)==length and zlib.crc32(part)==crc,'Section checksum')
        if not i:
            names=json.loads(part)['clocks']
            require(isinstance(names,list) and len(names)==24 and all(isinstance(n,str) for n in names)
                    and len(set(names))==24 and {'mist','shower','drops','walk'}<=set(names),'Clock names')
    require(start==len(wire),'Trailing data')
    inflater=zlib.decompressobj(31)
    raw=inflater.decompress(part,size+1)
    require(inflater.eof and not inflater.unused_data and len(raw)==size and
            struct.unpack_from('<4sIIII',raw)==(b'LFD1',W,H,60,len(names)),'Bad transport')
    return raw,names

def bookmark(text,edition):
    # A pasted URL is only a source of a fragment. Never fetch its origin.
    text=compact(text,'waymarks')
    match=re.fullmatch(r'(?:(v[12])\.([a-f0-9]{8})\.)?(\d{1,4}),([0-7]),(-|\d{1,4}),(\d{1,2})',text.rsplit('#',1)[-1],re.ASCII)
    require(match,'Bad bookmark')
    version,key,n,rain,fixed,mask=match.groups()
    require(version=='v2' or int(rain)<4,'Bad preset')
    layers=int(rain) if version=='v2' else (1<<int(rain))-1
    require((key or '28c747d7')==edition,'Different bookmark edition')
    require(int(n)<3600 and (fixed=='-' or int(fixed)<3600) and int(mask)<16,'Bookmark range')
    return int(n),layers,None if fixed=='-' else int(fixed),int(mask)

def sdk():
    lib=C.CDLL(str(Path(__file__).resolve().parents[3]/'sdk/native/out/libphasepaint.so'))
    for name,args in dict(pp_open=[P,Z,P,C.POINTER(P)],pp_create_renderer=[P,C.POINTER(P)],
                          pp_set_ground=[P,C.POINTER(Target)],pp_render_filtered=[P,C.POINTER(Request),C.POINTER(Target),P,C.c_uint64],
                          pp_close=[P],pp_destroy_renderer=[P]).items():
        fn=getattr(lib,name)
        fn.argtypes=args
        fn.restype=None if name in ('pp_close','pp_destroy_renderer') else C.c_int
    return lib

def render(site,fragment):
    metadata=asset(site/'lamps.json',2048)
    n,rain,fixed,mask=bookmark(fragment,f'{zlib.crc32(metadata):08x}')
    wire=asset(site/'edition.pt',128)
    require(len(wire)==128,'Bad edition length')
    d=struct.unpack('<32I',wire)
    require(wire[:4]==b'PT01' and d[1]==1 and zlib.crc32(wire[:124])==d[31]
            and sum(d[4:31:3])+W*H*36<=192<<20,'Bad edition')
    ground=png(site/'ground.png',d[3],(3*W,3*H))
    require(zlib.crc32(ground.tobytes())==d[2],'Ground pixels')
    spec=json.loads(metadata)
    require(spec['edition']==d[31] and len(spec['patches'])==4,'Mixed edition')
    for i,p in enumerate(spec['patches']):
        x,y,r,b=p['box']
        require(0<=x<r<=W*3 and 0<=y<b<=H*3 and r-x<=512 and b-y<=680,'Lamp bounds')
        if not mask&(1<<i):
            ground.paste(png(site/f'dark-{i}.png',p['crc'],(r-x,b-y)),(x,y))
    lib=sdk()
    output=Image.new('RGBA',ground.size)
    rgb=C.create_string_buffer(W*H*4)
    dst=Target(C.addressof(rgb),len(rgb),W*4)
    for i in range(9):
        x,y=i%3*W,i//3*H
        raw,names=unpack(asset(site/f'{i}.pp',36<<20,d[6+3*i]),d[4+3*i])
        clocks=struct.iter_unpack('<III',raw[32:32+12*len(names)])
        pairs=(Phase*len(names))()
        hidden=sum(1<<names.index(k) for j,k in enumerate(['mist','shower','drops']) if rain & (1<<j)==0)
        scene,renderer=P(),P()
        require(lib.pp_open(raw,len(raw),None,C.byref(scene))==0,'Native open')
        try:
            require(lib.pp_create_renderer(scene,C.byref(renderer))==0,'Native renderer')
            for j,(period,step,offset) in enumerate(clocks):
                pairs[j]=Phase((n*step+offset)%period,period)
            if fixed is not None:
                pairs[names.index('walk')]=Phase(fixed,3600)
            base=ground.crop((x,y,x+W,y+H)).tobytes()
            src=Target(C.cast(C.c_char_p(base),P),len(base),W*4)
            require(lib.pp_set_ground(renderer,C.byref(src))==0,'Ground rejected')
            req=Request(n,Rect(0,0,W,H),W,H,pairs,len(names))
            require(lib.pp_render_filtered(renderer,C.byref(req),C.byref(dst),None,hidden)==0,'Native draw')
            output.paste(Image.frombytes('RGBA',(W,H),rgb.raw),(x,y))
        finally:
            lib.pp_destroy_renderer(renderer)
            lib.pp_close(scene)
    return output

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site',type=Path)
    parser.add_argument('bookmark')
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    render(args.site,args.bookmark).save(args.output,format='PNG')
