import {test} from 'node:test';
import assert from 'node:assert/strict';
import {read,record} from '../recording/trace.mjs';
import {simulate} from '../queue/model.mjs';
import {openCapture,makeCapture} from './capture.mjs';

const rows=simulate().samples;
const frames=record(rows.length,8,100,i=>rows[i]);
const bytes=makeCapture('Yöposti',10000,frames);
const data=JSON.parse(new TextDecoder().decode(bytes));
test('the desk receives an unchanged, independently readable recording and cursor',()=>{
  const copy=bytes.slice(),sample=openCapture(copy);
  copy.fill(0);
  assert.deepEqual(Buffer.from(data.frames,'base64'),Buffer.from(frames));
  assert.equal(sample.name,'Yöposti');
  assert.equal(sample.atMs,10000);
  assert.equal(sample.durationMs,read(frames).durationMs);
  assert.equal(sample.at(10000).waiting.value,57);
  assert.equal(sample.at(17000).waiting.value,0);
  for(const [i,row] of rows.entries()){
    const s=sample.at(i*100);
    assert.deepEqual(Object.values(s).map(o=>o.value),row.slice(0,6));
  }
});
test('a different timebase, reordered columns, junk and a corrupt last sample all fail before use',()=>{
  const altered=record(rows.length,8,100,i=>i===rows.length-1?[999,0,0,0,810,90,0,0]:rows[i]);
  for(const patch of [{format:'other'},{model:'other'},{atMs:10001},{atMs:-1},{atMs:17100},
      {atMs:1.5},{name:''},{name:'a'.repeat(513)},{columns:[...data.columns].reverse()},
      {url:'invalid'},{frames:'123'},{frames:data.frames+' '},
      ...[altered,frames.slice(0,-1),record(rows.length,8,10,i=>rows[i])].map(b=>({frames:Buffer.from(b).toString('base64')}))]){
    assert.throws(()=>openCapture(Buffer.from(JSON.stringify({...data,...patch}))));
  }
  for(const input of [null,Buffer.alloc(2000001),Buffer.of(0xff)])assert.throws(()=>openCapture(input));
  assert.throws(()=>makeCapture('test',10000,altered));
});
