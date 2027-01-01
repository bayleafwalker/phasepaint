import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Scope is the one temporary Chromium process. Timestamps on either side
// come from CLOCK_MONOTONIC, including the meter samples.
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
  if(active){
    assert(times.length>2 && refresh.size===1 && gaps[0]>=0,'Missing or ambiguous presentation feedback');
    const [period]=refresh;
    assert(Number.isInteger(period)&&period>0,'Missing display refresh period');
  }
  const nth=q=>gaps[Math.floor(q*gaps.length)];
  const ms=b.ms-a.ms,joules=(b.mJ-a.mJ)/1000,watts=(b.mJ-a.mJ)/ms;
  const sampled=a.intervals!==undefined||b.intervals!==undefined;
  if(sampled)assert(Number.isInteger(a.intervals)&&Number.isInteger(b.intervals)&&b.intervals>a.intervals&&
    b.maxSampleGapMs>0&&b.maxSampleGapMs<=500,'Invalid sampled meter window');
  const energy=sampled?{estimatedJoules:joules,estimatedWatts:watts,
    intervals:b.intervals-a.intervals,maxSampleGapMs:b.maxSampleGapMs}:{joules,watts};
  return {ms,...energy,
    presentations:times.length,refreshNs:[...refresh],flags:[...flags],medianMs:nth(.5),p95Ms:nth(.95),maxMs:gaps.at(-1)};
}

const cg=()=>readFileSync('/proc/self/cgroup','utf8').match(/^0::(.*)$/m)?.[1];
export function cpu(){
  try{
    const root=join('/sys/fs/cgroup',cg());
    const limit=readFileSync(join(root,'cpu.max'),'utf8').trim();
    const raw=readFileSync(join(root,'cpu.stat'),'utf8').trim();
    return {limit,...Object.fromEntries(raw.split('\n').map(s=>s.split(' ')))};
  }catch{return null}
}
export function pressure(a,b){
  if(!a||!b || a.limit!==b.limit)return undefined;
  return {limit:a.limit,periods:b.nr_periods-a.nr_periods,throttled:b.nr_throttled-a.nr_throttled,
    usageMs:(b.usage_usec-a.usage_usec)/1000,throttledMs:(b.throttled_usec-a.throttled_usec)/1000};
}
