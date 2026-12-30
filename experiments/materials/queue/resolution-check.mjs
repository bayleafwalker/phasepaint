// Longer independent control. Replay all 21,600 possible policy pins, plus
// a healthy-at-6 s endpoint per rate, rather than pruning eventless ticks.
import assert from 'node:assert/strict';
import {simulate,branch,TICKS_PER_SECOND as hz} from './model.mjs';
import {sweepRecovery} from './resolution.mjs';

function sameEvent(a,b){
  return a.tick===b.tick&&a.id===b.id&&a.worker===b.worker&&a.lane===b.lane&&
    a.attempt===b.attempt&&a.kind===b.kind&&a.reason===b.reason;
}
const from=4*hz,to=6*hz;
// A second scheduler. Equal service and retry times let us merge just
// two ordered lists, fresh arrivals and returns. Compute completion i
// directly from eligibility and completion i−5, without a worker calendar.
function verifySchedule(rate,recovery,events){
  const finishes=[0,0,0,0,0],retries=[];
  let fresh=0,front=0,i=0,j=0;
  while(fresh<rate*10||front<retries.length){
    const arrival=fresh<rate*10?fresh*hz/rate:Infinity;
    const job=arrival<=(retries[front]?.ready??Infinity)
      ? {ready:arrival,id:++fresh,attempt:1}:retries[front++];
    const finish=Math.max(job.ready,finishes[i%5])+180;
    finishes[i++%5]=finish;
    const reason=job.id%10===0?'permanent':finish>=from&&finish<recovery?'transient':null;
    const kind=!reason?'ack':reason==='permanent'||job.attempt===3?'dead':'delay';
    if(kind==='delay')retries.push({ready:finish+1800,id:job.id,attempt:job.attempt+1});
    while(j<events.length&&!['ack','dead','delay'].includes(events[j].kind))j++;
    const e=events[j++];
    if(!e||e.tick!==finish||e.id!==job.id||e.attempt!==job.attempt||e.kind!==kind||e.reason!==reason)
      throw Error('Independent completion mismatch at '+rate+'/s, pin '+recovery+', job '+job.id);
  }
  assert.equal(j,events.length);
  return i;
}

for(const rate of [60,90,120]){
  const root=simulate({outage:true,classified:true,rate});
  const {pairs,rounding}=sweepRecovery(rate);
  const changes=new Map(pairs.filter(p=>p.event!==null).map(p=>[p.tick,p]));
  const state=[];
  let previous,revision=0,completions=0;
  for(let tick=from;tick<=to;tick++){
    const run=branch(root,{outage:false},tick);
    completions+=verifySchedule(rate,tick,run.events);
    if(previous){
      const different=previous.events.length!==run.events.length||
        previous.events.some((event,i)=>!sameEvent(event,run.events[i]));
      assert.equal(different,changes.has(tick-1),rate+' at '+(tick-1));
      if(different){
        const i=previous.events.findIndex((e,j)=>!run.events[j]||!sameEvent(e,run.events[j]));
        assert.equal(previous.events[i].tick,tick-1);
        assert.equal(previous.events[i].id,changes.get(tick-1).id);
        revision++;
      }
    }
    state.push({revision,dead:run.events.filter(e=>e.kind==='dead').length});
    previous=run;
  }
  for(const entry of rounding){
    let changed=0,terminalChanges=0,maxDelta=0;
    for(let i=0;i<to-from;i++){
      // Integer half-up quantisation, with a clock origin at 4 s.
      const numerator=hz*entry.gridMs;
      const frame=Math.floor((2000*i+numerator)/(2*numerator));
      const saved=Math.floor((2*frame*numerator+1000)/2000);
      if(state[i].revision!==state[saved].revision)changed++;
      const delta=Math.abs(state[i].dead-state[saved].dead);
      if(delta)terminalChanges++;
      maxDelta=Math.max(maxDelta,delta);
    }
    assert.deepEqual({gridMs:entry.gridMs,changed,terminalChanges,maxDelta},entry);
  }
  console.log(rate,'arrivals/s,',state.length,'full replays,',revision,'distinct changes and',completions,'checked completions. All three grids agree.');
}
