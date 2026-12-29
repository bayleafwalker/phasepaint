// Feed the same malformed payloads as native, then inspect the post-index
// bytes from the actual Blood Wasm ABI before comparing the two public APIs.
import assert from 'node:assert/strict'
import {readFileSync as file} from 'node:fs'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
const wasm=file(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const [source,transport,...bad]=process.argv.slice(2)
for(const name of bad)await assert.rejects(openProgram(wasm,file(name)),/Invalid LFB1/,name)
const plain=file(source),packed=file(transport)
const {instance}=await WebAssembly.instantiate(wasm)
const e=instance.exports
e.__wasm_call_ctors?.()
const base=e.memory.grow(Math.ceil((packed.length+2048)/65536))*65536
const data=new Uint8Array(e.memory.buffer,base,packed.length)
data.set(packed)
const table=base+Math.ceil(packed.length/8)*8
assert.equal(e.program_index(base,packed.length/4,table,129),1)
assert.ok(plain.equals(data),'Indexed LFB1 differs from original')
const a=await openProgram(wasm,plain),b=await openProgram(wasm,packed)
for(const t of [0,1,288,384,287,0,2n**53n-1n]){
  assert.ok(Buffer.from(a.draw(t)).equals(Buffer.from(b.draw(t))))
  assert.deepEqual(a.events(t),b.events(t))
}
const turns=Array.from({length:a.clockCount},(_,i)=>[i+1,i+5])
assert.ok(Buffer.from(a.drawPhases(turns)).equals(Buffer.from(b.drawPhases(turns))))
assert.deepEqual(a.eventsAtPhases(turns),b.eventsAtPhases(turns))
