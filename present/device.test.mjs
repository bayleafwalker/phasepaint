import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {device,summarize} from './device.mjs';
import {verifyReport} from './device-report.mjs';

const html=device();
const {build,samples,show}=JSON.parse(html.match(/id="payload">([^<]+)<\/script>/)[1]);
test('the device check contains one real player, the public drawing and no rehearsal notes',()=>{
  assert.equal(html,readFileSync(new URL('device.html',import.meta.url),'utf8'));
  assert.equal(html.split('function player(').length,2);
  assert.equal(html.split('function createShow(').length,2);
  assert.equal(show.duration,34000);
  assert.equal(show.cues.length,6);
  assert.ok(show.cues.every(c=>!('notes' in c)));
  assert.match(html,/default-src 'none'/);
  assert.doesNotMatch(html,/fetch\(|<script[^>]* src=/);
});

test('each 24 Hz interval counts once, including a submillisecond crossing and excluding the final endpoint',()=>{
  const changes=[[0,0,0],[41.6,41.6,0],[41.7,41.7,0],[125,125,1],[1000,1000,1]];
  const one=summarize([changes],1000,2);
  assert.deepEqual(one,{updates:5,reached:2,positions:3,positionsBySecond:[3],p95GapMs:875,maxGapMs:875});
  const two=summarize([changes,changes],1000,2);
  assert.deepEqual(two.positionsBySecond,[6]);
  assert.equal(two.reached,4);
  assert.equal(two.maxGapMs,875);
  assert.equal(summarize([[[0,0,0]]],1000,2).p95GapMs,null);
  for(const row of [[0,2,1],[43,1,1],[43,2,0],[43,2,2],[NaN,2,1],[43,1001,1]])
    assert.throws(()=>summarize([[[1,1,1],row]],1000,2),/playback sequence/);
});

function trial(n=1){
  const passes=Array.from({length:n},(_,i)=>({completed:true,
    updates:[...show.cues.map(({at},j)=>[i*35000+at,at,j]),[i*35000+34002,34000,5]]}));
  return {build,durationMs:34000,cues:show.cues.map(c=>c.id),requested:n,completed:n,
    labels:samples.map(([id])=>({id})),columns:['elapsedMs','positionMs','cueIndex'],
    elapsedMs:n*35000,passes,binsPerSecond:24,interrupted:null,summary:summarize(passes.map(p=>p.updates),34000,6)};
}

test('recount the raw report and reject a stale edition, invented readings or hidden interruptions',()=>{
  const sustained=trial(18);
  assert.equal(verifyReport(sustained).reached,108);
  assert.equal(sustained.summary.positions,108);
  for(const change of [
    r=>r.build='previous',r=>r.summary.positions++,r=>r.summary.positionsBySecond.reverse(),
    r=>r.passes.pop(),r=>r.passes[0].updates[1][2]=0,r=>r.passes[0].updates[2][0]=0,
    r=>r.passes[0].updates.pop(),r=>r.completed=0,r=>r.interrupted='stopped',
  ]){
    const altered=trial();
    change(altered);
    assert.throws(()=>verifyReport(altered));
  }
  const short=trial();
  short.interrupted='Stopped early';
  short.completed=0;
  short.passes[0].completed=false;
  short.passes[0].updates.pop();
  short.summary=summarize([short.passes[0].updates],34000,6);
  assert.equal(verifyReport(short).reached,6);
});
