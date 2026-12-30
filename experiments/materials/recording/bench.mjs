import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { read, record } from './trace.mjs';
import { simulate } from '../queue/model.mjs';

const stats=[];
function run(name,n,row) {
  const start=performance.now();
  const bytes=record(n,8,100,row);
  const written=performance.now();
  const recording=read(bytes);
  const opened=performance.now();
  const seeks=[], N=10000;
  let checksum=0;
  for(let i=0;i<N;i++) {
    const ms=(i*1112201)%(recording.durationMs+1);
    const t=performance.now();
    const values=recording.at(ms);
    seeks.push((performance.now()-t)*1000);
    checksum+=values[0]+values[1];
  }
  seeks.sort((a,b)=>a-b);
  const ms=v=>Number(v.toFixed(2));
  stats.push({name,rows:n,raw:n*8*4,bytes:bytes.length,gzip:gzipSync(bytes,{level:9}).length,
    encodeMs:ms(written-start),openMs:ms(opened-written),p99SeekUs:ms(seeks[9900]),maxSeekUs:ms(seeks[N-1]),checksum});
}
for(const [name,rules] of [['normal',{bad:0}],['retries',{}],['outage',{outage:true}],['classified',{outage:true,classified:true}]]) {
  const samples=simulate(rules).samples;
  run(name,samples.length,i=>samples[i]);
}
const n=8*36000+1;
run('idle',n,()=>[0,0,0,0,0,0,0,0]);
run('brief bursts',n,i=>[Math.floor(i/36000),i%36000<100?i%36000:0,1,0,0,0,0,0]);
run('all change',n,i=>[i,i+1,i+2,i+3,i+4,i+5,i+6,i+7]);
console.table(stats);
for(const source of ['../queue/model.mjs','trace.mjs']){
  const content=readFileSync(new URL(source,import.meta.url));
  console.log(source,content.length,gzipSync(content,{level:9}).length);
}
