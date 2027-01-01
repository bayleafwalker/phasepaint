import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createShow} from './show.mjs';
import {starter,retime,split,keyPosition,position,slotValue,insert,objectAt} from './timeline.mjs';

test('change one cue duration while keeping external clocks and preserving the far end',()=>{
  const d=starter();
  const loop=structuredClone(d.tracks.pulse);
  d.areas=[{label:'Route',rect:[300,280,500,40],at:3000,end:6000,axis:'x'}];
  const shift=retime(d,1,6000);
  assert.deepEqual(d.cues.map(c=>c.at),[0,3000,9000]);
  assert.equal(shift(3500),4000);
  assert.equal(d.duration,12000);
  assert.deepEqual(d.tracks.pulse,loop);
  assert.equal(d.areas[0].end,9000);
  const a=createShow(starter()),b=createShow(d);
  for(const ms of [0,2100,2999,3000,3340,5598,5900,6000,6854,9000])
    assert.equal(a.sample('route-x',ms),b.sample('route-x',shift(ms)));
  assert.throws(()=>retime(d,1,1),/coincide/);
});
test('stretch a cue inside linear motion without moving either neighbouring pose',()=>{
  const d=starter();
  d.tracks.travel={keys:[300,40,8900,-12]};
  d.tracks.all={curve:'linear',keys:[0,0,4500,22,9000,9]};
  d.tracks.until={keys:[0,5,3000,6,5500,8]};
  d.tracks.flat={keys:[0,1,9000,1]};
  const original=structuredClone(d);
  retime(d,1,3000);
  assert.deepEqual(d,original);
  const before=createShow(original);
  const shift=retime(d,1,6000);
  const after=createShow(d);
  for(const name of ['travel','all','until','flat','dash','visible']){
    for(let t=0;t<=9000;t+=5){
      assert(Math.abs(before.sample(name,t,17)-after.sample(name,shift(t),17))<1e-10,name+' at '+t);
    }
  }
  assert.deepEqual(d.tracks.flat.keys,[0,1,12000,1]);
  assert.deepEqual(d.tracks.dash,original.tracks.dash);
  assert.equal(d.tracks.visible.keys.length,original.tracks.visible.keys.length);
  const revised=structuredClone(d.tracks);
  retime(d,1,3000);
  retime(d,1,6000);
  assert.deepEqual(d.tracks,revised);
});
test('fork a shared trajectory without changing siblings or creating unused position tracks',()=>{
  const d=starter();
  const path=structuredClone(d.tracks['route-x']);
  const sig=d.art.at(-1);
  sig.x=['route-x',2,1];
  keyPosition(d,sig,3500,84,219);
  const original=sig.x;
  assert.deepEqual(d.tracks['route-x'],path);
  assert.equal(createShow(d).sample(sig.x,0),path.keys[1]*2+1);
  assert.equal(createShow(d).sample(sig.x,3500),84);
  for(let n=0;n<12;n++)keyPosition(d,sig,3800+n,85+n,220);
  assert.equal(sig.x,original);
  assert.equal(Object.keys(d.tracks).length,Object.keys(starter().tracks).length+2);
  const twin=structuredClone(sig);
  twin.id='second';
  d.art.push(twin);
  keyPosition(d,twin,3500,262,252);
  const show=createShow(d);
  assert.notEqual(sig.x,twin.x);
  assert.equal(show.sample(sig.x,3500),84);
  assert.equal(show.sample(twin.x,3500),262);
  assert.throws(()=>keyPosition(d,{x:'pulse'},2000,22,44),/ambient/);
});
test('shift every key by the same amount, split and extend the drawing',()=>{
  const d=starter(),obj=d.art.at(-1);
  const t=3000;
  position(d,obj,t,0,500,354,false);
  const show=createShow(d);
  for(const ms of [0,2333,4333,8111])assert.equal(slotValue(show,obj.x,ms,0),show.sample('route-x',ms)+8);
  assert.equal(obj.y,354);
  assert.equal(split(d,1,4850),4850);
  assert.equal(split(d,2,4850),5425);
  for(const kind of ['label','box','flow']){
    const index=insert(d,kind);
    assert.equal(objectAt(d,index),d.art.at(-1));
  }
  assert.equal(createShow(d).cueAt(5425),3);
});
test('interaction accepts only bounded internal time targets',()=>{
  const data=starter();
  const base={label:'Jump',rect:[0,0,20,20],at:2000};
  for(const extra of [{url:'https://example.org'}, {end:4000}, {axis:'x'}, {end:2000,axis:'x'},
    {end:12000,axis:'y'}, {rect:[1199,0,2,3]}, {label:''}, {at:3.5}]){
    assert.throws(()=>createShow({...data,areas:[{...base,...extra}]}));
  }
  assert.throws(()=>createShow({...data,areas:Array(33).fill(base)}));
});

test('ambient scrubbing has its own bounds and does not retime with a cue',()=>{
  const data=starter();
  const loop={label:'Wind',rect:[300,280,500,40],at:0,end:17999,axis:'x',period:18000};
  data.areas=[loop];
  createShow(data);
  retime(data,0,5000);
  assert.equal(loop.end,17999);
  for(const period of [0,null,'18000',17999,3600001])
    assert.throws(()=>createShow({...data,areas:[{...loop,period}]}));
  assert.throws(()=>createShow({...data,art:[{group:[],crisp:1}]}),/pixel/);
});

test('the starter shows the signal, closes the relay, then lights the lamp',()=>{
  const d=starter(),show=createShow(d);
  assert.deepEqual(d.areas.map(a=>show.cueAt(a.at)),[0,1,2]);
  assert.equal(show.sample('switch',0),-31);
  assert.equal(show.sample('switch',3450),0);
  assert.equal(show.sample('lit',5900),0);
  assert.equal(show.sample('lit',6500),1);
  assert.equal(show.sample('visible',3250),0);
});
