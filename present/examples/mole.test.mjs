import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mole,reference} from './mole.mjs';
import {createShow} from '../show.mjs';
import {retime} from '../timeline.mjs';

const file=readFileSync(new URL('./mole.json',import.meta.url),'utf8');
const data=JSON.parse(file), show=createShow(data);
const painting=data.art.find(o=>o.id==='painting');
const base=new Uint32Array(96*48);
const patches=[];

// Independent integer rasterizer for only the cropped horizontal runs in
// this painting. Reject a gap, undecoded command, off-plate run or bad colour.
function unpack(o){
  const found=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(data.palette[o.fill]);
  assert.ok(found);
  const [r,g,b]=found.slice(1).map(s=>parseInt(s,16));
  const color=(0xff000000|b<<16|g<<8|r)>>>0;
  let index=0;
  const list=[];
  for(const m of o.path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)Z/g)){
    assert.equal(m.index,index);
    index+=m[0].length;
    const [,x,y,n,back]=m.map(Number);
    assert.ok(x+n<=96 && y<48 && n>0 && n===back);
    list.push([color,96*y+x,96*y+x+n]);
  }
  assert.equal(index,o.path.length);
  return list;
}
for(const o of painting.group){
  if(o.path)for(const run of unpack(o))base.fill(...run);
  else for(const pose of o.group)
    patches.push({track:pose.opacity,runs:pose.group.flatMap(unpack)});
}
const pixels=new Uint32Array(96*48);
const bytes=Buffer.from(pixels.buffer);
function raster(ms,air){
  pixels.set(base);
  for(const {track,runs} of patches)if(show.sample(track,ms,air))
    for(const run of runs)pixels.fill(...run);
  return bytes;
}
test('the compiled edition contains a complete plate and has no external painting dependency',()=>{
  assert.equal(file,JSON.stringify(mole)+'\n');
  assert.ok(base.every(c=>c>>>24===255));
  assert.equal(painting.crisp,true);
  assert.throws(()=>unpack({path:'M94 21h7v1h-7Z',fill:painting.group[0].fill}));
  assert.ok(!raster(0,0).equals(Buffer.from(reference.draw(288))),'the witness must detect the wrong pose');
});
test('all 2,881 Blood samples agree with the 20 s talk including the return to origin',()=>{
  for(let i=0;i<=2880;i++){
    const ms=Math.ceil(i*1000/144);
    assert.ok(raster(ms,ms).equals(Buffer.from(reference.draw(i))),'different pixel at sample '+i);
    assert.equal(!!show.sample('passing',ms),reference.events(i).includes('passing-light'),'event '+i);
  }
  for(const ms of [1999,2000,2083,2084,16999,17000,17083,17084])
    assert.equal(show.sample('passing',ms),+(ms%5000>=2000 && ms%5000<=2083));
});
test('mixed holds match direct Blood phase inputs while either clock seeks backwards',()=>{
  for(let t=0;t<4096;t++){
    const ms=(7919*t)%20001,air=(123457*t)%65536;
    const ref=reference.drawPhases([[Math.floor(ms*144/1000),720],[Math.floor(air*144/1000)+36,192]]);
    assert.ok(raster(ms,air).equals(Buffer.from(ref)),'different hold '+ms+' '+air);
  }
  const changed=structuredClone(data);
  retime(changed,0,7100);
  assert.deepEqual(changed.areas.at(-1),data.areas.at(-1));
  assert.deepEqual(changed.tracks.wave,data.tracks.wave);
  assert.equal(changed.areas.at(-2).end,22100);
});
