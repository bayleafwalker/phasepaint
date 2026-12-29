// Exercise a 4096-pose, one-Hz publication through the real page loader.
// Only the last pose has ink. Do not fetch 371 empty intervening pages.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {openPages} from './pages.mjs'

const [root,pin]=process.argv.slice(2)
const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const requested=[]
globalThis.location=new URL('https://memory.test/')
globalThis.fetch=async url=>{
  const file=url.pathname.slice(1)
  assert.match(file,/^(pages\.json|0\.gz|372\.gz)$/)
  requested.push(file)
  return new Response(readFileSync(join(root,file)))
}
const reader=await openPages(wasm,'/pages.json',pin)
const before=await reader.prepare({ticks:[4094]})
assert.equal(before.draw(4094)[0],0)
assert.throws(()=>before.draw(4095),/Pose not loaded/)
const last=await reader.prepare({phases:[[[-1,4096]]]})
assert.equal(last.draw(4095)[0],255)
assert.equal(last.draw(0xffffffffffffffffn)[0],255)
assert.equal(last.draw(4096)[0],0)
assert.deepEqual(requested,['pages.json','0.gz','372.gz'])
