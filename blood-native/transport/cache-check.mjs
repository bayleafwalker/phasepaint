// Test a six-pose program one group at a time through the production reader.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {openPages} from './pages.mjs'

const [root,pin]=process.argv.slice(2)
const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const manifest=JSON.parse(readFileSync(join(root,'pages.json')))
const minimum=manifest.groups[0].rawBytes
const budget=minimum+16
let corrupt=false,slow=false,received=0,calls=0
globalThis.location=new URL('https://memory.test/')
globalThis.fetch=async (url,{signal})=>{
  calls++
  const file=url.pathname.slice(1)
  assert.match(file,/^(pages\.json|[0-5]\.gz)$/)
  if(slow&&file==='4.gz')await new Promise((_,reject)=>
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  const bytes=readFileSync(join(root,file))
  if(corrupt&&file==='4.gz')bytes[0]^=1
  received+=bytes.length
  return new Response(bytes)
}
const open=cacheBytes=>openPages(wasm,'/pages.json',pin,{cacheBytes})
for(const n of [0,1.5,NaN,33554433])await assert.rejects(open(n),/budget/)
assert.equal(calls,0)
await assert.rejects(open(minimum-1),/Index exceeds/)
assert.equal(calls,1)
received=calls=0
const reader=await open(budget)
const load=(...ticks)=>reader.prepare({ticks})
const old=await load(1,2)
assert.equal(reader.residentBytes,budget)
await assert.rejects(load(1,2,3),/window exceeds/)
await assert.rejects(reader.prepare({complete:true}),/window exceeds/)
assert.equal(calls,4)
await load(1)
const fresh=await load(3)
assert.equal(reader.evictions,1)
assert(fresh.covers(1)&&fresh.covers(3)&&!fresh.covers(2))
assert.throws(()=>fresh.draw(2),/not loaded/)
assert.equal(old.draw(2)[2*4],255)
corrupt=true
await assert.rejects(load(4),/Invalid download/)
corrupt=false
assert.equal(reader.evictions,1)
slow=true
const before=load(4)
const after=await load(3)
await assert.rejects(before,/abort/)
slow=false
assert.equal(after,fresh)
const end=await reader.prepare({phases:[[[-4,6]]]})
assert(end.covers(2)&&end.covers(3)&&!end.covers(1))
assert.equal(reader.evictions,2)
assert.equal(reader.refetchBytes,manifest.groups[2].bytes)
assert.deepEqual(old.draw(2),end.drawPhases([[2,6]]))
for(let t=0;t<520;t++)await load(t%5+1)
assert.equal(reader.receipts.length,512)
assert.equal(reader.bytes,received)
assert.equal(reader.requestCount,calls)
assert.equal(reader.residentBytes,budget)

// A tour can revisit an old group before a more recent one. Look ahead
// without fetching hinted pages or losing old views on a malformed hint.
const tour=await open(budget)
const initial=await tour.prepare({ticks:[1,2]})
const prior=tour.requestCount
for(const futureTicks of [null,[1n<<64n],Array(129).fill(1),[-1],[1.5]])
  await assert.rejects(tour.prepare({ticks:[3],futureTicks}))
assert.equal(tour.requestCount,prior)
const hinted=await tour.prepare({ticks:[3],futureTicks:[1,4,2]})
assert.equal(tour.requestCount,prior+1)
assert(hinted.covers(1)&&hinted.covers(3)&&!hinted.covers(2)&&!hinted.covers(4))
assert.deepEqual(hinted.draw(1),initial.draw(1))
assert.equal(await tour.prepare({ticks:[1]}),hinted)
assert.equal(tour.residentBytes,budget)
assert.equal(tour.refetchBytes,0)
