import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { record, read } from './trace.mjs';
import { simulate } from '../queue/model.mjs';

const tmp=mkdtempSync(join(tmpdir(),'materials-')), tool=join(tmp,'inspect'), file=join(tmp,'run');
after(()=>rmSync(tmp,{recursive:true,force:true}));
execFileSync(process.env.CC||'cc',['-std=c99','-Wall','-Wextra','-Werror','-pedantic','-O2','samples.c','inspect.c','-o',tool],{cwd:new URL('.',import.meta.url)});
const invoke=(b,times=[])=>{
  writeFileSync(file,b);
  return spawnSync(tool,[file,...times.map(String)],{encoding:'utf8'});
};
function compare(bytes,times,expected) {
  const local=read(bytes);
  const c=invoke(bytes,times);
  assert.equal(c.status,0,c.stderr);
  const rows=c.stdout.trim().split('\n').map(line=>line.split(' ').map(Number));
  assert.equal(rows.length,times.length);
  times.forEach((ms,i)=>{
    const want=expected(ms);
    assert.deepEqual(local.at(ms),want);
    assert.deepEqual(rows[i],want);
  });
}
test('wire example independent of the writer, caller buffer reuse, final hold',()=>{
  const bytes=Buffer.from('4d545331640000000300000002000000180000002700000007000000020000000202000b000000','hex');
  compare(bytes,[0,100,199,200,Number.MAX_SAFE_INTEGER],ms=>[7,ms>=200?11:2]);
  const r=read(bytes);
  bytes.fill(0);
  assert.deepEqual(r.at(200),[7,11]);
  assert.throws(()=>r.at(-1)); assert.throws(()=>r.at(1.5));
});
test('all 18 published configurations plus two outage policies and two shared-pool cases',()=>{
  const inputs=[{outage:true},{outage:true,classified:true},{shared:true},{shared:true,rate:120,outage:true}];
  for (const rate of [60,90,120]) for (const bad of [0,1]) for (const limit of [1,2,3]) inputs.push({rate,bad,limit});
  for(const options of inputs) {
    const {samples}=simulate(options);
    const bytes=record(samples.length,8,100,i=>samples[i]);
    const times=[...samples.map((_,i)=>i*100),...samples.map((_,i)=>100*((i*127)%samples.length)+99),0,1e12];
    compare(bytes,times,ms=>samples[Math.min(samples.length-1,Math.floor(ms/100))]);
  }
});
test('short, full and partial blocks with all sixteen fields including max unsigned word',()=>{
  for (const n of [1,255,256,257,512,1025]) {
    const row=i=>Array.from({length:16},(_,j)=>j===0?0xffffffff:(i*j*0x85ec)>>>0);
    compare(record(n,16,7,row),Array.from({length:n},(_,i)=>(n-i-1)*7+3),ms=>row(Math.floor(ms/7)));
  }
});
test('unreadable rows, offset/width/count/step and mask errors are rejected by both readers',()=>{
  const raw=record(260,2,100,i=>[i,9]);
  function bad(bytes) { assert.throws(()=>read(bytes)); assert.equal(invoke(bytes).status,1); }
  const b=Buffer.from(raw);
  for(const [pos,val] of [[0,0],[4,0],[8,0],[8,4194305],[12,17],[16,0],[20,b.length+1],[24,b.length-1]]) {
    const v=Buffer.from(b); v.writeUInt32LE(val,pos); bad(v);
  }
  for(const [pos,n] of [[36,0],[37,0],[37,4],[38,16],[43,1],[b.length-7,4]]) {
    const v=Buffer.from(b);v[pos]=n;bad(v);
  }
  for(const end of [0,15,24,b.length-1]) bad(b.subarray(0,end));
  bad(Buffer.concat([b,Buffer.of(1)]));
  for (const v of [-1,1.3,2**32,NaN]) assert.throws(()=>record(1,1,1,()=>[v]));
});
test('eight hours at 10 Hz with a short burst each hour, direct seeks and gaps',()=>{
  const count=288001;
  const row=i=>[Math.floor(i/36000),i%36000<100?i%36000:0,1,0,0,0,0,0];
  const bytes=record(count,8,100,row);
  assert.ok(bytes.length<60000);
  compare(bytes,[0,1000,25600,25599,1e6,4e6,...Array.from({length:8192},(_,i)=>i*77239%28800001)],ms=>row(Math.floor(ms/100)));
});
