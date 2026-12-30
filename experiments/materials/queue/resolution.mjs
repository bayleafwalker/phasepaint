// Sweep one decision clock only. All other events keep their exact timestamps.
// Node 24, no browser, network or changes to the runtime.
import {fileURLToPath} from 'node:url';
import {simulate,branch,compare,TICKS_PER_SECOND as hz,SAMPLE_TICKS} from './model.mjs';
const start=4*hz,end=6*hz;
const ms=t=>Math.round(t*1000/hz);
const recovery=(parent,t)=>branch(parent,{outage:false},t);
const terminal=run=>run.samples.at(-1)[5];
const resolution=[1,10,100];

export function sweepRecovery(rate){
  const parent=simulate({rate,bad:1,limit:3,classified:true,outage:true});
  // Until recovery, each history has exactly the parent's prefix. Only
  // completions inspect outage state. Collisions at a tick form one decision
  // boundary, even when several workers finish at that instant.
  const groups=new Map();
  for(const e of parent.events){
    if(e.tick<start||e.tick>=end||!['dead','delay','ack'].includes(e.kind))continue;
    if(!groups.has(e.tick))groups.set(e.tick,[]);
    groups.get(e.tick).push(e);
  }
  const pairs=[];
  for(const [tick,events] of groups){
    const early=recovery(parent,tick),late=recovery(parent,tick+1);
    const diff=compare(early,late);
    const lastTry=events.filter(e=>e.reason==='transient'&&e.kind==='dead').length;
    const firstCounts=early.samples.findIndex((a,i)=>a.slice(0,6).some((n,j)=>n!==late.samples[i]?.[j]));
    pairs.push({tick,workers:events.length,transient:events.filter(e=>e.reason==='transient').length,lastTry,
      sameMs:ms(tick)===ms(tick+1),id:diff.first?.left.id??null,
      event:diff.first?.tick??null,sample:diff.sample?.tick??null,
      counterTick:firstCounts<0?null:firstCounts*SAMPLE_TICKS,drainShift:late.finish-early.finish,
      earlyDead:terminal(early),lateDead:terminal(late),attemptsAdded:late.tried-early.tried});
  }

  // r is the first healthy tick. The completion at t is still a failure
  // exactly when t < r. Each crossed transient boundary leaves at least
  // one different decision in the ledger. Accumulate observed terminal
  // differences, which can stay zero even when a retry was taken.
  const crossed=new Map(pairs.filter(p=>p.event!==null).map(p=>[p.tick,p]));
  const decisions=[0],extraDead=[0];
  for(let t=start;t<end;t++){
    const p=crossed.get(t);
    decisions.push(decisions.at(-1)+(p?1:0));
    extraDead.push(extraDead.at(-1)+(p?p.lateDead-p.earlyDead:0));
  }
  const rounding=resolution.map(gridMs=>{
    const unit=gridMs*hz;
    let changed=0,terminalChanges=0,maxDelta=0;
    for(let r=start;r<end;r++){
      // Round to the nearest grid point, then the nearest integer tick.
      // Halfway cases round towards later times, as in Math.round.
      const saved=Math.round(Math.round(r*1000/unit)*unit/1000);
      if(decisions[r-start]!==decisions[saved-start])changed++;
      const delta=Math.abs(extraDead[r-start]-extraDead[saved-start]);
      if(delta)terminalChanges++;
      maxDelta=Math.max(maxDelta,delta);
    }
    return {gridMs,changed,terminalChanges,maxDelta};
  });
  const changed=pairs.filter(p=>p.event!==null);
  const terminalChanges=changed.filter(p=>p.earlyDead!==p.lateDead);
  const lags=changed.map(p=>p.sample-p.event);
  const complete=changed.every(p=>p.sample!==null&&p.counterTick!==null);
  if(!complete)throw Error('Different event histories with indistinguishable recorded counts');
  const summary={rate,completions:[...groups.values()].flat().length,boundaries:pairs.length,
    changed:changed.length,sameMs:changed.filter(p=>p.sameMs).length,
    terminalChanges:terminalChanges.length,sameMsTerminal:terminalChanges.filter(p=>p.sameMs).length,
    minLagTicks:Math.min(...lags),maxLagTicks:Math.max(...lags)};
  return {summary,rounding,pairs};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const results=[60,90,120].map(sweepRecovery);
  if(process.argv.includes('--json'))console.log(JSON.stringify(results,null,2));
  else{
    console.table(results.map(r=>r.summary));
    console.table(results.flatMap(r=>r.rounding.map(x=>({rate:r.summary.rate,points:end-start,...x}))));
  }
}
