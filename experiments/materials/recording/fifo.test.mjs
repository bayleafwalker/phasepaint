import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {curate, readTalk} from '../curate.mjs';
import {queueSignals} from '../host/signals.mjs';
import {read, record} from './trace.mjs';

const tmp=mkdtempSync(join(tmpdir(),'fifo-'));
after(()=>rmSync(tmp,{recursive:true,force:true}));
function compile(source){
  const binary=join(tmp,source);
  execFileSync(process.env.CC||'cc',['-std=c99','-pedantic','-Wall','-Wextra','-Werror','-O2',
    'samples.c','fifo.c',source+'.c','-o',binary],{cwd:new URL('.',import.meta.url)});
  return binary;
}
const probe=compile('fifo_probe');
const dir=process.env.PP_FIFO_RUNS ? resolve(process.env.PP_FIFO_RUNS) : join(tmp,'runs');
if(!process.env.PP_FIFO_RUNS) curate(readTalk(),dir);
const {runs}=JSON.parse(readFileSync(join(dir,'views.json')));
const names=['arrived','waiting','busy','delayed','done','dead'];
const columns=[...names,'ageMs','activity'];
const binding=key=>[key,'u32',key==='busy'?'workers':'messages'];
const path=id=>join(dir,id+'.frames');

function invoke(file, times, {model='fifo-v1',bind=null,exit=0}={}) {
  const args=[file,model,...(bind?['--bind',...bind]:[]),...times.map(String)];
  const p=spawnSync(probe,args,{encoding:'utf8'});
  assert.equal(p.status,exit,p.stderr+' '+p.stdout.slice(0,200));
  return p.stdout.trim().split('\n');
}
function sampleTimes(trace) {
  const times=[];
  for(let i=0;i<trace.count;i++) times.push(i*100,(trace.count-1-i)*100+99);
  return [...times,0,1,10000,Number.MAX_SAFE_INTEGER];
}
function typed(row) {
  return Object.fromEntries(names.map((name,i)=>{
    const [,type,unit]=binding(name);
    return [name,{type,unit,value:row[i]}];
  }));
}
function native(file,times){
  return invoke(file,times).map((line,i)=>{
    const [ms,...row]=line.split(' ').map(Number);
    assert.equal(ms,times[i]);
    assert.equal(row.length,names.length);
    return typed(row);
  });
}
function fixture(row,step=100) {
  const file=join(tmp,'synthetic.frames');
  const bytes=record(1,row.length,step,()=>row);
  writeFileSync(file,bytes);
  return {file,trace:read(bytes)};
}

test('standalone C99 callers can reject missing or swapped columns and keep a resolved frame',()=>{
  execFileSync(compile('fifo_api_test'));
});

test('native snapshots agree with every browser-module field at boundaries, gaps and reverse seeks',t=>{
  let samples=0;
  for(const [id,meta] of Object.entries(runs)){
    assert.equal(meta.model,'fifo-v1');
    assert.deepEqual(meta.columns,columns);
    const trace=read(readFileSync(path(id)));
    const times=sampleTimes(trace);
    const c=native(path(id),times);
    times.forEach((ms,i)=>{
      assert.deepEqual(c[i],queueSignals(trace,ms,meta.model));
      assert.deepEqual(c[i],typed(trace.at(ms)));
    });
    samples+=times.length;
  }
  assert.ok(samples>0);
  t.diagnostic(samples+' samples, '+samples*names.length+' typed values');
});

test('outage policies exchange the lead in cumulative deliveries',()=>{
  assert.deepEqual(invoke(path('outage'),[10000,14000]),[
    '10000 900 189 5 7 655 44','14000 900 0 0 0 810 90']);
  assert.deepEqual(invoke(path('classified'),[10000,14000]),[
    '10000 900 112 5 0 692 91','14000 900 0 0 0 797 103']);
  for(const key of names){
    const value=queueSignals(read(readFileSync(path('retries'))),10000)[key].value;
    assert.deepEqual(invoke(path('retries'),[10000],{bind:binding(key)}),['10000 '+value]);
  }
});

test('zero, unsigned max, missing inputs, wrong units, bad signals and invalid time stay distinct',()=>{
  const {file,trace}=fixture([0xffffffff,0,0,0,0xffffffff,0,0xffffffff,31]);
  assert.deepEqual(invoke(file,[0],{bind:binding('waiting')}),['0 0']);
  assert.deepEqual(invoke(file,[0],{bind:binding('done')}),['0 4294967295']);
  assert.deepEqual(native(file,[0])[0],queueSignals(trace,0));
  for (const [bind,reason] of [
    [binding('activity'),'unknown'],[binding('ageMs'),'unknown'],[binding('Waiting'),'unknown'],
    [binding('__proto__'),'unknown'],[['waiting','i32','messages'],'type'],
    [['busy','u32','messages'],'unit'],[['done','u32','workers'],'unit']]) {
    assert.deepEqual(invoke(file,[0],{bind,exit:1}),['0 unavailable '+reason]);
  }
  assert.deepEqual(invoke(file,[0],{model:'fifo-v2',exit:1}),['0 unavailable schema']);
  assert.deepEqual(queueSignals(trace,0,'fifo-v2'),{});
  for (const ms of [-1,0.5,NaN,Number.MAX_SAFE_INTEGER+1]){
    assert.deepEqual(invoke(file,[ms],{exit:1}),['unavailable time']);
    assert.deepEqual(queueSignals(trace,ms),{});
  }
});

test('malformed transport, wrong dimensions, overflow, busy and activity bounds fail closed',()=>{
  for(const [row,step,reason] of [
    [[1,0,0,0,0,0,0,0],100,'imbalance'],
    [[0,0xffffffff,0,0,1,0,0,0],100,'imbalance'],
    [[6,0,6,0,0,0,0,0],100,'imbalance'],
    [[0,0,0,0,0,0,0,32],100,'imbalance'],
    [Array(7).fill(0),100,'schema'],[Array(8).fill(0),101,'schema']]) {
    const {file,trace}=fixture(row,step);
    assert.deepEqual(invoke(file,[0],{exit:1}),['0 unavailable '+reason]);
    assert.deepEqual(queueSignals(trace,0),{});
  }
  const bytes=record(3,8,100,i=>[i,0,0,0,i===1?0:i,0,0,0]);
  const file=join(tmp,'mixed.frames');
  writeFileSync(file,bytes);
  assert.deepEqual(invoke(file,[0,100,200,0],{exit:1,bind:binding('done')}),
    ['0 0','100 unavailable imbalance','200 2','0 0']);
  writeFileSync(file,bytes.subarray(0,-1));
  assert.deepEqual(invoke(file,[0],{exit:1}),['']);
  assert.throws(()=>read(bytes.subarray(0,-1)));
});

test('Chromium counter values match native seeks and render zero vs unavailable on the same inbox',
  {skip:!process.env.CHROME && 'Set CHROME for real browser verification'}, async t=>{
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const origin='https://fifo.invalid/';
  const fixtures=new Map([
    ['trace.mjs','./trace.mjs'],['signals.mjs','../host/signals.mjs'],
    ['reader.mjs','../studio/reader.mjs'],['example.mjs','../studio/example.mjs'],
  ].map(([key,relative])=>[origin+key,readFileSync(new URL(relative,import.meta.url))]));
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===origin) return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'});
    if(!fixtures.has(url)) return route.abort();
    return route.fulfill({contentType:'text/javascript',body:fixtures.get(url)});
  });
  await page.goto(origin);
  await page.evaluate(async()=>{
    window.modules=await Promise.all(['trace','signals','reader','example'].map(name=>import('/'+name+'.mjs')));
  });
  await page.context().setOffline(true);
  let visual=0;
  for (const [id,meta] of Object.entries(runs)) {
    const file=path(id), bytes=readFileSync(file), times=sampleTimes(read(bytes));
    const expected=native(file,times);
    const results=await page.evaluate(({bytes,times,model})=>{
      const [{read},{queueSignals},{drawScene},{example}]=window.modules;
      const trace=read(new Uint8Array(bytes));
      const root=document.querySelector('main');
      const probes=[];
      const states=times.map(ms=>{
        const counters=queueSignals(trace,ms,model);
        const svg=drawScene(root,example,'normal',ms,counters);
        const target=svg.querySelector('[data-id="inbox"]');
        const text=target.querySelector('[data-readout="waiting"]').textContent;
        if(target.dataset.available!=='true' || text!==String(counters.waiting.value))
          throw Error('Wrong drawing value at '+ms);
        return counters;
      });
      const valid=queueSignals(trace,0,model).waiting;
      for(const value of [valid,null,{...valid,type:'i32'},{...valid,unit:'workers'},
          {...valid,value:-1},{...valid,value:2**32},valid]){
        const svg=drawScene(root,example,'normal',0,value?{waiting:value}:{});
        const target=svg.querySelector('[data-id="inbox"]');
        probes.push([target.dataset.available,target.querySelector('[data-readout="waiting"]').textContent]);
      }
      return {states,probes};
    },{bytes:Array.from(bytes),times,model:meta.model});
    assert.deepEqual(results.states,expected);
    assert.deepEqual(results.probes,[['true','0'],...Array(5).fill(['false','Unavailable']),['true','0']]);
    visual+=times.length;
  }
  t.diagnostic(visual+' rendered inbox states, '+visual*names.length+' typed values, Chromium '+browser.version());
});
