import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyAmd,integrator} from './display-meter.mjs';
import {feedback} from './display-feedback.mjs';

test('power uses the observed, unequal monotonic intervals and labels derived energy',()=>{
  const sample=integrator('card1');
  const a=sample(1000,10e6,true);
  sample(1080,30e6);
  const b=sample(1200,40e6,true);
  assert.equal(b.mJ-a.mJ,5800); // 80 ms at 20 W, 120 ms at 35 W
  const row=feedback('wp_presentation#24.clock_id(1)',a,b,false);
  assert.equal(row.estimatedJoules,5.8);
  assert.equal(row.estimatedWatts,29);
  assert.equal(row.intervals,2);
  assert.equal(row.maxSampleGapMs,120);
  assert(!('joules' in row) && !('watts' in row));
  const c=sample(1210,40e6,true);
  const next=feedback('wp_presentation#24.clock_id(1)',b,c,false);
  assert.equal(next.maxSampleGapMs,10);
  assert.equal(next.intervals,1);
  assert.equal(next.estimatedJoules,.4);
  assert.throws(()=>feedback('wp_presentation#24.clock_id(1)',a,{...b,intervals:undefined},false),/meter/);
});

test('reject invalid power samples, backwards clocks and holes exceeding 500 ms',()=>{
  const sample=integrator('card1');
  sample(1000,21e6,true);
  for(const power of [NaN,Infinity,-10,0,1.2])assert.throws(()=>sample(1001,power),/power/);
  for(const stamp of [NaN,999,1000,1501])assert.throws(()=>sample(stamp,21e6),/interval/);
});

test('match the selected AMD card by PCI ID and exact libdrm model, independent of GPU order',()=>{
  const id={deviceId:0x7550,vendorId:0x1002};
  const devices=[{...id,deviceId:0x164e},id];
  const name='AMD Radeon RX 9070 XT',renderer='ANGLE (AMD, '+name+' (radeonsi gfx1201 ACO), OpenGL ES 3.2)';
  verifyAmd(devices,renderer,id.deviceId,name);
  assert.throws(()=>verifyAmd(devices,renderer,id.deviceId,'AMD Radeon RX 9070'),/renderer/);
  assert.throws(()=>verifyAmd(devices,renderer,0x164e,'AMD Radeon 610M'),/renderer/);
  assert.throws(()=>verifyAmd(devices,'SwiftShader',id.deviceId,name),/renderer/);
  assert.throws(()=>verifyAmd([id,id],renderer,id.deviceId,name),/PCI/);
  assert.throws(()=>verifyAmd([{...id,vendorId:0x1234}],renderer,id.deviceId,name),/PCI/);
});
