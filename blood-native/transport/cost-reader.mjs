// Isolated subprocess. Supply only the compiler's local group files to the
// unmodified browser reader. No HTTP, platform cache or network timings.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {openPages} from './pages.mjs'
import {hash} from './delivery.mjs'
import assert from 'node:assert/strict'

const root=process.argv[2]
const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const plan=JSON.parse(readFileSync(join(root,'plan.json')))
const raw=gunzipSync(readFileSync(join(root,'target.gz')),{maxOutputLength:33554432})
const full=await openProgram(wasm,raw)
globalThis.location=new URL('https://cost.invalid/')
globalThis.fetch=async url=>{
  assert.equal(url.origin,location.origin)
  assert.match(url.pathname,/^\/[0-9]+\/(?:pages\.json|[0-9]+\.gz)$/)
  return new Response(readFileSync(join(root,url.pathname)))
}
const poses=[0n,...plan.seeks.map(BigInt)]
const result=[]
for(const [step,pin] of plan.pages){
  const reader=await openPages(wasm,'/'+step+'/pages.json',pin)
  const windows=[]
  let bytes=0,files=0
  for(const start of poses){
    const ticks=Array.from({length:plan.window},(_,i)=>start+BigInt(i))
    const page=await reader.prepare({ticks})
    for(const t of ticks){
      assert.deepEqual(page.draw(t),full.draw(t))
      assert.deepEqual(page.events(t),full.events(t))
    }
    windows.push({sample:String(start),bytes:reader.bytes-bytes,requests:reader.receipts.length-files})
    bytes=reader.bytes;files=reader.receipts.length
  }
  const all=await reader.prepare({complete:true})
  assert.equal(await hash(all.copyTransport()),await hash(raw))
  result.push({step,windows,viewed:bytes,requests:files,complete:reader.bytes,groups:reader.groupCount})
}
console.log(JSON.stringify(result))
