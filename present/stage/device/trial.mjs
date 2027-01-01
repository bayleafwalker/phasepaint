import {createHash} from 'node:crypto'
import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')

export function edition(path){
  const bytes=read(join(path,'edition.json'))
  const {files,engine,works}=JSON.parse(bytes)
  const data=new Map()
  for(const [name,info] of Object.entries(files)){
    assert(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-z0-9]+)+$/.test(name),'Unexpected asset path')
    const body=read(join(path,name))
    assert.equal(digest(body),info.sha256,'Changed asset '+name)
    assert.equal(body.length,info.bytes)
    data.set('/'+name,body)
  }
  for(const [asset,source] of [[engine,'../../../experiments/living/lifeblood/life.wasm'],
    [works.find(w=>w.id==='ferry').program,'../../../experiments/living/ferry/last-ferry.qfp.gz'],
    [works.find(w=>w.id==='station').program,'../post/last-collection.qfp.gz']]){
    assert.equal(files[asset.path].sha256,digest(read(new URL(source,import.meta.url))),'Wrong public media')
  }
  return {data,hashes:{manifest:digest(bytes),index:files['index.html'].sha256,wasm:files[engine.path].sha256}}
}

export function browserMs(before,after){
  let ms=0,stable=0
  for(const p of before){
    const q=after.find(o=>o.id===p.id&&o.type===p.type)
    if(!q)continue
    assert(Number.isFinite(q.cpuTime)&&q.cpuTime>=p.cpuTime,'Bad CPU counter')
    ms+=(q.cpuTime-p.cpuTime)*1000
    stable++
  }
  assert(stable>0&&ms>0,'Missing browser CPU counters')
  return {browserCpuMs:ms,processes:stable,churn:before.length+after.length-2*stable}
}

export const hashes={
  still:'ferry/p0.288h.0h.0h',sailing:'ferry/0.0.0.0',
  moored:'ferry/0.288h.0.0',post:'post/0.100h.0.0'
}

// The common feedback reader reports gaps between presentations. Also check
// the two edges so a short burst in an otherwise occluded minute cannot pass.
export function endGaps(trace,start,end){
  let first,last
  for(const [,args] of trace.matchAll(/wp_presentation_feedback#\d+\.presented\(([^)]+)\)/g)){
    const [hi,lo,ns]=args.split(',').map(Number)
    const t=(hi*2**32+lo)*1000+ns/1e6
    if(t>=start&&t<end){
      first??=t
      last=t
    }
  }
  return first===undefined?end-start:Math.max(first-start,end-last)
}

export function verify(row){
  const {elapsedMs,ms,duration,mode,writes,lamps,water,presentations}=row
  assert(Object.hasOwn(hashes,mode),'Wrong mode')
  assert(Number.isInteger(row.updates)&&row.updates>=0&&row.updates<=writes,'Inconsistent image count')
  assert(elapsedMs>=duration-2&&elapsedMs<duration+1500,'Interrupted playback')
  assert(ms>=elapsedMs&&ms<elapsedMs+500,'Misaligned energy sample window')
  if(mode==='still')assert.equal(writes,0,'Unexpected writes when paused')
  else{
    const gap=Math.max(row.writeMaxMs,row.maxMs,row.edgeMs)
    assert(row.updates>2&&presentations>2&&gap<=2000,'Stalled playback')
    assert(water>1,'Frozen water')
    if(mode==='moored')assert.equal(lamps,1,'Boat moved while moored')
    else assert(lamps>1,'Frozen lamp')
  }
}

export function order(smoke){
  const still=['still',10000],sail=['sailing',20000],hold=['moored',20000]
  return smoke?[['still',3000],['sailing',4000],['moored',4000],['post',4000]]:
    [still,sail,hold,still,['post',60000,10],still,hold,sail,still]
}
