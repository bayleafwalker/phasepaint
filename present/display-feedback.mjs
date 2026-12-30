import assert from 'node:assert/strict';

// Scope is the one temporary Chromium process. Timestamps on either side
// come from CLOCK_MONOTONIC, including the two NVML samples.
export function feedback(trace,a,b,active){
  assert(trace.includes('.clock_id(1)'),'Expected CLOCK_MONOTONIC');
  assert(a.device===b.device && b.mJ>a.mJ && b.ms>a.ms,'Expected increasing same-board counters');
  const times=[],refresh=new Set(),flags=new Set();
  for(const [,args] of trace.matchAll(/wp_presentation_feedback#\d+\.presented\(([^)]+)\)/g)){
    const [hi,lo,ns,period,,,kind]=args.split(',').map(Number);
    const t=(hi*2**32+lo)*1000+ns/1e6;
    if(t>=a.ms && t<b.ms){times.push(t);refresh.add(period);flags.add(kind)}
  }
  const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
  if(active)assert(times.length>2 && refresh.size===1 && gaps[0]>=0,'Missing or ambiguous presentation feedback');
  const nth=q=>gaps[Math.floor(q*gaps.length)];
  return {ms:b.ms-a.ms,joules:(b.mJ-a.mJ)/1000,watts:(b.mJ-a.mJ)/(b.ms-a.ms),
    presentations:times.length,refreshNs:[...refresh],flags:[...flags],medianMs:nth(.5),p95Ms:nth(.95),maxMs:gaps.at(-1)};
}
