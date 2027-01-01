import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {simulatePolicy} from '../../experiments/materials/event/policy-oracle.mjs';
import {createShow} from '../show.mjs';
import {retime} from '../timeline.mjs';
import {report} from '../tick.mjs';
import {tick,receipts,journey} from './tick.mjs';

// Independently specify the two histories. Keep model-generated times and
// the ordinal of each event out of this oracle.
const reference=[0,1].map(n=>simulatePolicy({
  shared:true,rate:60,bad:1,limit:2,outage:true,classified:true,
},[
  {tick:14400+n,patch:{outage:false}},
  {tick:16200+n,patch:{classified:false}},
  {tick:18000+n,patch:{limit:3}},
  {tick:19800+n,patch:{outage:true}},
  {tick:21600+n,patch:{limit:2,classified:true}},
]));
const [a,b]=reference.map(events=>new Map(events.filter(e=>e.kind==='dead'||e.kind==='ack').map(e=>[e.id,e])));
const model=createShow(tick);

test('all 780 receipts and 221 changing envelopes follow the independent agenda',()=>{
  assert.deepEqual(reference.map(e=>e.at(-1).tick),[38460,38460]);
  assert.deepEqual(reference.map(e=>e.filter(v=>v.kind==='start').length),[804,805]);
  assert.equal(receipts.length,780);
  const marks=new Map(tick.art.find(o=>o.id==='changed').group.map(mark=>[mark.id,mark]));
  const later=[],sooner=[];
  assert.equal(marks.size,221);
  for(let i=0;i<780;i++){
    const id=i<600?i+1:'B'+(i-599);
    const left=a.get(id),right=b.get(id);
    assert.equal(left.kind,right.kind);
    assert.deepEqual(receipts[i].slice(0,3),[left.tick,right.tick,left.kind==='ack']);
    const mark=marks.get('letter-'+(i+1));
    if(left.tick===right.tick){
      assert.equal(mark,undefined);
      continue;
    }
    const row=Math.floor(i/60);
    assert(mark.path.startsWith('M'+(85+18*(i%60))+' '+(178+17*row+(row>=10?13:0))+'h14v10'));
    const at=Math.min(left.tick,right.tick);
    assert.equal(mark.fill,left.tick<right.tick?'gold':'aqua');
    assert.equal(model.sample(mark.opacity,at-1),0);
    assert.equal(model.sample(mark.opacity,at),1);
    (left.tick<right.tick?later:sooner).push(at);
  }
  assert.deepEqual([later.length,sooner.length,receipts.filter(row=>row[2]).length],[220,1,720]);
  assert.equal(receipts.filter(([l,r,ok])=>l<r&&ok).length,207);
  for(const t of new Set([0,38460,...later,...sooner])){
    assert.equal(model.sample('later',t),later.filter(at=>at<=t).length);
    assert.equal(model.sample('sooner',t),sooner.filter(at=>at<=t).length);
  }
});

test('the first changed decision, both journeys and the earlier letter stay exact',()=>{
  const [left,right]=reference;
  const i=left.findIndex((e,j)=>JSON.stringify(e)!==JSON.stringify(right[j]));
  assert.equal(i,819);
  assert.deepEqual([left[i],right[i]].map(e=>[e.tick,e.id,e.kind]),[[14400,201,'ack'],[14400,201,'delay']]);
  assert.deepEqual(receipts[200],[14400,30180,true,[],[14400,20820]]);
  assert.deepEqual(receipts[260],[29160,19800,true,[19800],[]]);
  assert.equal(tick.cues[model.cueAt(14400)].id,'split');
  assert.equal(tick.cues[model.cueAt(14401)].id,'edit');
  assert.equal(tick.duration,38460);
  for(const [run,events] of reference.entries()){
    const stops=events.filter(e=>e.id===201&&['delay','ack'].includes(e.kind));
    for(const [stop,e] of stops.entries()){
      const key='stop-'+run+'-'+stop;
      assert.equal(model.sample(key,e.tick),1);
      assert.equal(model.sample(key,e.tick-1),0);
    }
  }
});

test('giving the first decision three seconds on screen keeps the cursor aligned with the mail',()=>{
  const copy=structuredClone(tick);
  const shift=retime(copy,model.cueAt(14400),3000);
  const edited=createShow(copy);
  assert.equal(shift(14401),17400);
  for(const t of [0,7200,12000,14399,14400,14401,14402,19800,20820,30180,38460]){
    for(const name of Object.keys(tick.tracks)){
      assert(Math.abs(edited.sample(name,shift(t))-model.sample(name,t))<1e-10,name+' at '+t);
    }
  }
  assert.equal(edited.sample('later',17399),1);
  assert.equal(copy.areas.at(-2).at,14400);
  assert.equal(copy.areas[0].at,17400);
});

test('switching envelopes preserves both arrivals and all intermediate attempts',()=>{
  const events=reference.map(run=>Map.groupBy(run,e=>e.id));
  for(const [index,row] of receipts.entries()){
    const data=journey(index,row,tick.duration);
    const id=index<600?index+1:'B'+(index-599);
    const mini=createShow({...tick,...data,areas:[]});
    for(let i=0;i<2;i++){
      const trail=events[i].get(id);
      const front=model.sample('row-'+Math.floor(index/60),trail[0].tick);
      assert(Math.abs(front-((index%60)*18+9))<1e-8,'arrival of '+id);
      assert.equal(mini.sample('draw-'+i,trail[0].tick),0);
      assert.equal(mini.sample('draw-'+i,trail.at(-1).tick),1);
      const stops=trail.filter(e=>['ack','dead','delay'].includes(e.kind));
      const markers=data.art[i+1].group.filter(o=>o.group?.length===2);
      assert.equal(markers.length,stops.length);
      for(const [j,{tick:t,kind}] of stops.entries()){
        const key=markers[j].group[1].opacity;
        assert.equal(mini.sample(key,t-1),0);
        assert.equal(mini.sample(key,t),1);
        assert.equal(markers[j].group[1].group[1].path.includes('L-1 3'),kind==='ack');
      }
    }
  }
});

test('the letter inspector ships one reader and editable data, with no simulator or requests',()=>{
  const html=readFileSync(new URL('../tick.html',import.meta.url),'utf8');
  assert.equal(html,report(),'Rebuild with node present/tick.mjs');
  const code=html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
  assert.equal(code.split('function createShow(').length,2);
  assert.doesNotMatch(code,/\bimport\b|\bfetch\(|simulatePolicy|recompute\(/);
  const hash=createHash('sha256').update(code).digest('base64');
  assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
  const data=JSON.parse(html.match(/id="data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(data,{show:tick,rows:receipts});
  assert.equal(readFileSync(new URL('tick.json',import.meta.url),'utf8'),JSON.stringify(tick)+'\n');
  assert.ok(gzipSync(JSON.stringify(tick),{level:9}).length<7*1024);
  assert.ok(gzipSync(html,{level:9}).length<24*1024);
});
