import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feedback,pressure} from './display-feedback.mjs';

test('presentation timestamps and board counters share a bounded monotonic window',()=>{
  const a={ms:1000,mJ:10000,device:'a'},b={ms:2000,mJ:42000,device:'a'};
  const frame=(sec,ns,hz=16666666)=>'wp_presentation_feedback#13.presented(0, '+sec+', '+ns+', '+hz+', 0, 0, 5)';
  const frames=[frame(0,990000000),frame(1,0),frame(1,50000000),frame(1,90000000),frame(2,0)].join('\n');
  const trace='wp_presentation#24.clock_id(1)\n'+frames;
  const row=feedback(trace,a,b,true);
  assert.equal(row.presentations,3);
  assert.equal(row.p95Ms,50);
  assert.equal(row.watts,32);
  assert.equal(row.joules,32);
  assert.throws(()=>feedback(frames,a,b,true),/MONOTONIC/);
  assert.throws(()=>feedback(trace.replaceAll('16666666','0'),a,b,true),/refresh/);
  assert.throws(()=>feedback(trace.replaceAll('16666666','NaN'),a,b,true),/refresh/);
  assert.throws(()=>feedback(trace,a,{...b,mJ:999},true),/counter/);
  assert.throws(()=>feedback(trace,a,{...b,device:'b'},true),/counter/);
  assert.throws(()=>feedback(trace,a,{...b,ms:1010},true),/feedback/);
  assert.throws(()=>feedback(trace+frame(1,100000000,9900000),a,b,true),/ambiguous/);
});

test('cgroup deltas describe the whole group only while the quota is unchanged',()=>{
  const a={limit:'120000 100000',nr_periods:30,nr_throttled:12,usage_usec:200,throttled_usec:0};
  const b={...a,nr_periods:35,nr_throttled:13,usage_usec:400,throttled_usec:1200};
  assert.deepEqual(pressure(a,b),{limit:a.limit,periods:5,throttled:1,usageMs:.2,throttledMs:1.2});
  assert.equal(pressure(null,b),undefined);
  assert.equal(pressure(a,{...b,limit:'max 100000'}),undefined);
});
