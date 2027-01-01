import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {walkTrace} from './walk-trace.mjs';
import {example,walkthrough} from './walk.mjs';
import {createShow} from './show.mjs';

const file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const show=JSON.parse(file('examples/mole.json'));
const api=walkTrace(show.duration);

test('the tour holds both clocks exactly across a seek and the viewer can scrub either way',()=>{
  const r=api.record();
  for(const p of [[0,6888,5000,0,1],[9,6888,5000,0,1],[10,6889,5000,0,1],
    [11,18000,0,135,0],[11,0,77,1201*601,0],[80,0,78,0,0],[81,0,78,0,1]])assert.ok(r.add(...p));
  const compressed=r.finish(9000);
  assert.deepEqual(compressed.changes,[[0,6888,5000],[10,1,0],[1,-6889,-4923,1201*601,0],
    [69,0,1,0],[1,0,0,0,1]]);
  const replay=api.open(compressed);
  for(const [t,ms,air,point,labels] of [[9000,0,78,0,1],[80,0,78,0,0],
    [10,6889,5000,0,1],[9,6888,5000,0,1],[79,0,77,1201*601,0],[0,6888,5000,0,1]])
    assert.deepEqual({...replay.at(t),t},{t,ms,air,point,labels});
  for(const t of [-1,0.5,NaN,9001])assert.throws(()=>replay.at(t));
});

test('reject invalid, unbounded and out-of-order recordings',()=>{
  const r=api.record();
  assert.throws(()=>r.add(1,0,0,0,0));
  for(const change of [[],[0,0],[0,20001,0],[1,0,0],[0,0,0,-1],[0,0,0,1201*601+1],
    [0,0,0,0,2],[0,0,0,0,1,1],[0,0,1e12+1],[0,0,'0'],[0,0,.2],[0,-1,0]])
    assert.throws(()=>api.open({end:100,changes:[change]}));
  for(const end of [0,.5,-1,NaN,180001])assert.throws(()=>api.open({end,changes:[[0,0,0]]}));
  for(const dt of [-1,0,101])assert.throws(()=>api.open({end:100,changes:[[0,0,0],[dt,1,0]]}));
  assert.throws(()=>api.open({end:10,changes:[]}));
  for(let i=0;i<20000;i++)assert.ok(r.add(i,i,0,0,1));
  assert.equal(r.add(20000,20000,0,0,1),false);
  assert.throws(()=>r.add(3,3,0,0,1));
  assert.throws(()=>r.finish(19998));
  const take=r.finish(20000);
  assert.equal(api.open(take).at(20000).ms,19999);
  take.changes.push([1,1,0]);
  assert.throws(()=>api.open(take));
});

test('North Mole keeps a wave while the beam turns and then holds the signal over moving water',()=>{
  const model=createShow(show);
  const tour=api.open(example(show));
  for(let t=6500;t<9000;t++){
    const pose=tour.at(t);
    assert.equal(pose.air,3350);
    assert.ok(pose.ms<=t && t-pose.ms<17);
  }
  assert.equal(tour.at(8999).ms,8983);
  assert.equal(tour.at(9000).ms,11800);
  assert.equal(tour.at(11999).ms,15600);
  for(let t=12000;t<=tour.end;t++){
    const {ms,air}=tour.at(t);
    assert.equal(ms,17014);
    assert.equal(model.sample('passing',ms),1);
    assert.ok(air<=t-8650&&t-8650-air<17);
  }
  assert.equal(tour.at(16000).air,7350);
});

test('one offline script and one public drawing carry the performance under 20 KiB compressed',()=>{
  const page=walkthrough();
  assert.equal(page,file('walk.html'));
  const check=html=>assert.ok(gzipSync(html,{level:9}).length<20*1024,'over budget');
  assert.throws(()=>check(page+file('examples/lock.json')),/over budget/);
  check(page);
  const [data,route]=JSON.parse(page.match(/id="performance">([^<]+)<\/script>/)[1]);
  assert.deepEqual(data,{...show,cues:show.cues.map(({notes,...cue})=>cue)});
  assert.deepEqual(route,example(show));
  assert.equal(page.split('function createShow(').length,2);
  assert.equal(page.split('</script>').length,3);
  const code=page.match(/<script type="module">([\s\S]*)<\/script>/)[1];
  assert.ok(page.includes("script-src 'sha256-"+createHash('sha256').update(code).digest('base64')+"'"));
  assert.doesNotMatch(code,/fetch\(|\bimport\b|\beval\(|getUserMedia|getDisplayMedia|MediaRecorder/);
});
