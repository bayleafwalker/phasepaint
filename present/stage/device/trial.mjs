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
  const required=['/index.html']
  for(const [asset,source] of [[engine,'../../../experiments/living/lifeblood/life.wasm'],
    [works.find(w=>w.id==='ferry').program,'../../../experiments/living/ferry/last-ferry.qfp.gz'],
    [works.find(w=>w.id==='station').program,'../post/last-collection.qfp.gz']]){
    assert.equal(files[asset.path].sha256,digest(read(new URL(source,import.meta.url))),'Wrong public media')
    required.push('/'+asset.path)
  }
  return {data,required,hashes:{manifest:digest(bytes),index:files['index.html'].sha256,wasm:files[engine.path].sha256}}
}

export function browserMs(before,after,paused=false){
  let ms=0,stable=0,hasHistory=false
  for(const p of before){
    const q=after.find(o=>o.id===p.id&&o.type===p.type)
    if(!q)continue
    assert(Number.isFinite(p.cpuTime)&&p.cpuTime>=0&&Number.isFinite(q.cpuTime)&&q.cpuTime>=p.cpuTime,'Bad CPU counter')
    hasHistory||=p.cpuTime>0
    ms+=(q.cpuTime-p.cpuTime)*1000
    stable++
  }
  // A quiet browser can stay below one visible counter increment. Require
  // working, previously nonzero counters, and positive deltas during motion.
  assert(stable>0&&(ms>0||(paused&&hasHistory)),'Missing browser CPU counters')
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

export function verify(row,display=true){
  const {elapsedMs,ms,duration,mode,writes,lamps,water,presentations}=row
  assert(Object.hasOwn(hashes,mode),'Wrong mode')
  assert(Number.isInteger(writes)&&writes>=0,'Inconsistent write count')
  assert(Number.isInteger(row.updates)&&row.updates>=0&&row.updates<=writes,'Inconsistent image count')
  assert(elapsedMs>=duration-2&&elapsedMs<duration+1500,'Interrupted playback')
  if(display)assert(ms>=elapsedMs&&ms<elapsedMs+500,'Misaligned energy sample window')
  else for(const key of ['presentations','ms','joules','watts','estimatedJoules','estimatedWatts',
    'intervals','maxSampleGapMs','refreshNs','flags','medianMs','p95Ms','maxMs','edgeMs'])
    assert(!(key in row),'Headless observations cannot include physical measurements')
  if(mode==='still')assert.equal(writes,0,'Unexpected writes when paused')
  else{
    assert(row.updates>2&&row.writeMaxMs<=2000,'Stalled playback')
    if(display){
      assert(presentations>2,'Missing presentation feedback')
      assert(row.maxMs<=2000,'Presentation feedback stalled within the window')
      assert(row.edgeMs<=2000,'Presentation feedback missing at a window edge')
    }
    assert(water>1,'Frozen water')
    if(mode==='moored')assert.equal(lamps,1,'Boat moved while moored')
    else assert(lamps>1,'Frozen lamp')
  }
}

// Keep a failed sample for diagnosis without crediting its time or energy.
export function recordWindow(output,row){
  try{verify(row,output.display)}
  catch(error){
    output.rejected={row,reason:error.message}
    throw error
  }
  output.windows.push(row)
}

export function order(smoke){
  const still=['still',10000],sail=['sailing',20000],hold=['moored',20000]
  return smoke?[['still',3000],['sailing',4000],['moored',4000],['post',4000]]:
    [still,sail,hold,still,['post',60000,10],still,hold,sail,still]
}
