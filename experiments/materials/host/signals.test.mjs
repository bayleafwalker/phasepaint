import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queueSignals} from './signals.mjs';
import {simulate} from '../queue/model.mjs';
import {record,read} from '../recording/trace.mjs';

const rows = simulate().samples;
const trace = read(record(rows.length,8,100,i=>rows[i]));
test('a pinned sample has values and units, including a real empty queue', () => {
  const view = queueSignals(trace, 10000);
  assert.deepEqual(view.waiting, {value:57,unit:'messages',type:'u32'});
  assert.deepEqual(view.busy, {value:5,unit:'workers',type:'u32'});
  assert.equal(queueSignals(trace, 14000).waiting.value, 0);
  assert.deepEqual(queueSignals(trace,10099),view);
  assert.deepEqual(Object.keys(view),['arrived','waiting','busy','delayed','done','dead']);
  view.waiting.value = 0;
  assert.equal(queueSignals(trace,10000).waiting.value,57);
});
test('unknown, absent, malformed and unbalanced observations are unavailable',()=>{
  for (const patch of [{width:7},{step:0},{step:101},{count:0},{at:undefined},
      {at(){throw Error('damaged');}},{at:()=>[1,0,0,0,0,0,0,0]},
      {at:()=>[0,0,0,0xffffffff,0,1,0,0]},
      {at:()=>[6,0,6,0,0,0,0,0]},{at:()=>[0,0,0,0,0,0,3.3,1]},
      {at:()=>[0,0,0,0,0,0,0,32]},{at:()=>new Array(8)}]) {
    assert.deepEqual(queueSignals({...trace,...patch},0),{});
  }
  for(const time of [-1,0.5,NaN,Number.MAX_SAFE_INTEGER+1])assert.deepEqual(queueSignals(trace,time),{});
  assert.deepEqual(queueSignals(trace,0,'other-model'),{});
  assert.deepEqual(queueSignals(null,0),{});
});
