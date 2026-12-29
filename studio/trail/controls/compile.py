"""Compile disjoint lamp replacements against one exact edition."""
from pathlib import Path
from PIL import Image,ImageChops
import sys,json,zlib
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from waymarks import illuminate,LIGHTS

src,dest=map(Path,sys.argv[1:])
bare=Image.open(src/'bare.png')
on=illuminate(bare.copy())
if on.convert('RGBA').tobytes()!=(src/'ground.rgba').read_bytes():
    raise ValueError('Different source plate')
off=illuminate(bare.copy(),0)
patches=[]
for i,(x,y,s) in enumerate(LIGHTS):
    box=(round(x-225*s),round(y-395*s),round(x+225*s),round(y+200*s))
    if any(max(box[0],l)<min(box[2],r) and max(box[1],t)<min(box[3],b)
           for l,t,r,b in (p['box'] for p in patches)):
        raise ValueError('Overlapping waymarks')
    crop=off.crop(box)
    path=dest/f'dark-{i}.png'
    crop.save(path)
    patches.append(dict(box=box,crc=zlib.crc32(path.read_bytes())))
    for rect in [(x-3,round(y-205*s),x+3,round(y-190*s)),(x-5,y,x+5,round(y+60*s))]:
        if not ImageChops.difference(on.crop(rect),off.crop(rect)).getbbox():
            raise ValueError('Missing wick or wet reflection')
for mask in range(16):
    expected=illuminate(bare.copy(),mask)
    assembled=on.copy()
    for i,p in enumerate(patches):
        if not mask&(1<<i):
            assembled.paste(Image.open(dest/f'dark-{i}.png'),p['box'])
    if ImageChops.difference(expected,assembled).getbbox():
        raise ValueError(f'Lamp mismatch {mask}')
wire=(dest/'edition.pt').read_bytes()
(dest/'lamps.json').write_text(json.dumps(dict(edition=zlib.crc32(wire[:124]),patches=patches)))
print('All 16 grounds matched the artist render')
