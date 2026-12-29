// Isolated subprocess. Supply only the compiler's local group files to the
// unmodified browser reader. No HTTP, platform cache or network timings.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {openPages} from './pages.mjs'
import {observe,replay} from './route.mjs'
import {hash} from './delivery.mjs'
import assert from 'node:assert/strict'

const root=process.argv[2]
const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const plan=JSON.parse(readFileSync(join(root,'plan.json')))
const raw=gunzipSync(readFileSync(join(root,'target.gz')),{maxOutputLength:33554432})
const full=await openProgram(wasm,raw)
const base=plan.baseline?await openProgram(wasm,gunzipSync(readFileSync(join(root,'base.gz')),
  {maxOutputLength:33554432})):null
if(plan.flow){
  const source=readFileSync(new URL('../../studio/current/current.wasm',import.meta.url))
  const {current_phase}= (await WebAssembly.instantiate(source)).instance.exports
  const ratio=(program,ms)=>program.schedule.map(([period,step,offset],i)=>[
    current_phase(ms,i,...plan.flow,program.hz,period,step,offset,0xffffffff)>>>0,period])
  for(const stop of plan.route){
    const hz=BigInt(full.hz)
    const ms=(BigInt(stop.sample)*1000n+hz-1n)/hz
    stop.phases=ratio(full,ms)
    if(base)stop.basePhases=ratio(base,ms)
  }
}
const work=plan.route&&observe(full,base,plan.route)
globalThis.location=new URL('https://cost.invalid/')
globalThis.fetch=async url=>{
  assert.equal(url.origin,location.origin)
  assert.match(url.pathname,/^\/[0-9]+\/(?:pages\.json|[0-9]+\.gz)$/)
  return new Response(readFileSync(join(root,url.pathname)))
}
const poses=[0n,...plan.seeks.map(BigInt)]
const result=[]
for(const [step,pin] of plan.pages){
  const path='/'+step+'/pages.json'
  const reader=await openPages(wasm,path,pin)
  const routes=[]
  if(plan.route)for(const cacheBytes of plan.budgets.length?plan.budgets:[32<<20])
    routes.push(await replay(wasm,path,pin,reader,full,plan.route,work,cacheBytes,plan.lookahead,plan.flow))
  const limits=[]
  for(const cacheBytes of plan.budgets){
    const entry={cacheBytes}
    limits.push(entry)
    const minimum=reader.requiredBytes({})
    if(minimum>cacheBytes){entry.minimum=minimum;continue}
    const limited=await openPages(wasm,path,pin,{cacheBytes})
    let peak=0
    for(const start of poses){
      const ticks=Array.from({length:plan.window},(_,i)=>start+BigInt(i))
      const required=limited.requiredBytes({ticks})
      if(required>cacheBytes){
        entry.minimum=required
        entry.stoppedAt=String(start)
        break
      }
      const view=await limited.prepare({ticks})
      assert.equal(view.programBytes,limited.residentBytes)
      assert(view.programBytes<=cacheBytes)
      peak=Math.max(peak,view.programBytes)
      for(const t of ticks){
        assert.deepEqual(view.draw(t),full.draw(t))
        assert.deepEqual(view.events(t),full.events(t))
      }
    }
    if(!entry.minimum)Object.assign(entry,{peak,evictions:limited.evictions,bytes:limited.bytes,
      repeated:limited.refetchBytes,requests:limited.requestCount})
  }
  const windows=[]
  let bytes=0,files=0
  for(const start of poses){
    const ticks=Array.from({length:plan.window},(_,i)=>start+BigInt(i))
    const page=await reader.prepare({ticks})
    for(const t of ticks){
      assert.deepEqual(page.draw(t),full.draw(t))
      assert.deepEqual(page.events(t),full.events(t))
    }
    windows.push({sample:String(start),bytes:reader.bytes-bytes,requests:reader.requestCount-files})
    bytes=reader.bytes;files=reader.requestCount
  }
  const all=await reader.prepare({complete:true})
  assert.equal(await hash(all.copyTransport()),await hash(raw))
  result.push({step,...(routes.length?{routes}:{}),...(limits.length?{limits}:{}),windows,viewed:bytes,requests:files,complete:reader.bytes,groups:reader.groupCount})
}
console.log(JSON.stringify(result))
