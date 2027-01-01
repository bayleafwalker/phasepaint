import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fromDrawing} from './import-drawing.mjs';
import {createShow} from './show.mjs';
import {office} from '../experiments/materials/host/office.mjs';
import {record} from '../experiments/materials/recording/trace.mjs';
import {makeCapture} from '../experiments/materials/host/capture.mjs';

const find=(show,id)=>show.art[1].group.find(o=>o.id===id);
const capture=makeCapture('Private run',100,record(3,8,100,i=>[
  [8,2,2,1,3,0,0,0],[11,0,3,2,5,1,0,0],[11,0,0,0,10,1,0,0]
][i]));

test('drawing objects retain identity, layering and cue visibility through arbitrary seeks',()=>{
  const drawing=office();
  const copy=structuredClone(drawing);
  const show=JSON.parse(JSON.stringify(fromDrawing(drawing)));
  assert.deepEqual(drawing,copy);
  const player=createShow(show);
  assert.equal(show.title,drawing.title);
  assert.deepEqual(show.cues,drawing.cues.map(({id,title,caption},i)=>({id,title,body:caption,at:i*8000})));
  const art=show.art[1].group;
  assert.deepEqual(art.flatMap(o=>o.id?[o.id]:[]).sort(),
    [...drawing.items,...drawing.cues.flatMap(c=>c.items)].map(o=>o.id).sort());
  assert.ok(art.indexOf(find(show,'take'))<art.indexOf(find(show,'inbox')));
  assert.equal(find(show,'line-1').path,'M66 465L134 461L212 462L295 466');
  for(const ms of [24000,8000,15999,7999,16000,0]){
    const index=Math.min(2,Math.floor(ms/8000));
    const visible=art.filter(o=>o.id&&(!o.opacity||player.sample(o.opacity,ms,43))).map(o=>o.id);
    assert.deepEqual(visible.sort(),[...drawing.items,...drawing.cues[index].items].map(o=>o.id).sort());
  }
});

test('recorded pin resolves all six signals, distinguishing zero and absence',()=>{
  const show=fromDrawing(office(),capture);
  const missing=fromDrawing(office());
  const expected={counter:'11 arrived',inbox:'0 waiting',worker:'3 busy',shelf:'2 delayed',
    delivered:'5 done',review:'1 dead',rejected:'1 dead'};
  for(const [id,value] of Object.entries(expected)){
    assert.equal(find(show,id).group.at(-1).text,value);
    assert.equal(find(missing,id).group.at(-1).text,'Unavailable');
  }
  assert.ok(!JSON.stringify(show).includes('Private run'));
  assert.ok(!JSON.stringify(show).includes(JSON.parse(new TextDecoder().decode(capture)).frames));
  assert.throws(()=>fromDrawing(office(),capture.slice(0,-1)));
});

test('straight and reversed elbow marks use independent elapsed time and original periods',()=>{
  const drawing=office();
  drawing.cues[1].items.find(o=>o.id==='rejoin').reverse=true;
  drawing.items.find(o=>o.id==='deliver').moving=false;
  const show=fromDrawing(drawing), player=createShow(show);
  assert.equal(find(show,'deliver').group.length,2);
  assert.equal(find(show,'reject').group[1].turn,29.47);
  const mark=find(show,'take').group.at(-1);
  assert.equal(player.sample(mark.x,8800,0),265);
  assert.equal(player.sample(mark.x,0,800),322.5);
  assert.equal(player.sample(mark.x,10,1600),265);
  const elbow=find(show,'rejoin').group;
  assert.equal(elbow[0].path,'M165 308L165 439L380 439');
  const bend=Math.round(2600*131/346);
  assert.equal(player.sample(elbow[2].x,8100,bend),165);
  assert.equal(player.sample(elbow[2].y,8100,bend),439);
  assert.equal(player.sample(elbow[2].y,8100,2600),308);
});

test('literal labels stay text and invalid or oversized projections are rejected',()=>{
  const drawing=office();
  drawing.items[0].text='<b>{}</b>';
  assert.equal(find(fromDrawing(drawing),'inbox').group[1].text,'<b>{}</b>');
  drawing.items[0].binding.unit='workers';
  assert.throws(()=>fromDrawing(drawing),/matching unit/);
  const broken=office();
  broken.items.find(o=>o.id==='take').to='shelf';
  assert.throws(()=>fromDrawing(broken),/connector/);
  const large=office();
  large.cues[0].caption='x'.repeat(181);
  assert.throws(()=>fromDrawing(large),/caption/);
  const dense=office();
  const points=Array.from({length:1000},(_,i)=>[i%900+.235,412.456]);
  for(let i=0;i<15;i++)dense.items.push({id:'stroke-'+i,type:'ink',tone:'ocean',width:1,points});
  assert.throws(()=>fromDrawing(dense),/path budget/);
});

test('recorded updates are shared by signal, seekable, and explicit about their data',()=>{
  const data=fromDrawing(office(),capture,{replay:true});
  const player=createShow(data);
  assert.equal(data.duration,3000);
  assert.deepEqual(data.cues.map(c=>c.at),[0,1000,2000]);
  const expected={counter:[8,11,11],inbox:[2,0,0],worker:[2,3,0],shelf:[1,2,0],
    delivered:[3,5,10],review:[0,1,1],rejected:[0,1,1]};
  const seen=new Set();
  for(const [id,values] of Object.entries(expected)){
    const label=find(data,id).group.at(-1);
    seen.add(label.value);
    for(const t of [3000,0,99,199,200,100,1,97,999]){
      assert.equal(player.sample(label.value,t),values[Math.min(2,Math.floor(t/100))]);
    }
  }
  assert.equal(seen.size,6);
  assert.equal(data.areas[0].at,100);
  assert.equal(data.areas[1].end,200);
  assert.ok(!JSON.stringify(data).includes('Private run'));
  assert.ok(!JSON.stringify(data).includes(JSON.parse(new TextDecoder().decode(capture)).frames));
  assert.throws(()=>fromDrawing(office(),null,{replay:true}),/recording/);
  const large=makeCapture('Large',0,record(1,8,100,()=>[1000001,0,0,0,1000001,0,0,0]));
  assert.throws(()=>fromDrawing(office(),large,{replay:true}),/count/);
  assert.equal(find(fromDrawing(office(),large),'delivered').group.at(-1).text,'1000001 done');
});
