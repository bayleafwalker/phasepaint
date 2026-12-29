import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRuntime} from './runtime.mjs'
import {phasesAt,phaseIndex} from '../phases.mjs'

const bytes = await readFile(new URL('life.wasm',import.meta.url))
const life = await createRuntime(bytes)
const last = (1n << 64n) - 1n

test('Blood matches exact classic phases and held slots for full 12 and 144 Hz moduli',()=>{
  const drivers = [{id:'water', seconds:[160,351], offset:[0,1]}]
  for (const hz of [12,144]) {
    const clocks = [{id:'water',modulus:hz*160,step:351,offset:0}]
    for (let t=0;t<=hz*160;t++) {
      const expected = phasesAt(drivers,t,hz).water
      const {water} = life.sample(clocks,t)
      assert.deepEqual(water, expected)
      assert.equal(life.slot(water,8),phaseIndex(expected,8))
    }
  }
})

test('upper half of u64 sample and u32 residue domains preserve unsigned bits',()=>{
  const clocks = [
    {id:'near-max',modulus:0xffffffff,step:0xfffffffe,offset:0xfffffffe},
    {id:'prime',modulus:4294967291,step:0xabcdefab,offset:0xdeadbeef},
    {id:'constant',modulus:1,step:0,offset:0}
  ]
  for (const t of [0n,1n,4294967294n,(1n<<63n)-1n,1n<<63n,last-1n,last]) {
    const inputs = life.sample(clocks,t)
    for (const {id,modulus,step,offset} of clocks) {
      const d = BigInt(modulus)
      const n = (t*BigInt(step)+BigInt(offset))%d
      assert.deepEqual(inputs[id],[n,d])
      for (const count of [1,8,96,163,384,3600,4096]) assert.equal(life.slot(inputs[id],count),Number(n*BigInt(count)/d))
    }
  }
})

test('all 8,390,656 slot boundaries in the raw Wasm ABI',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  for(let count=1;count<=4096;count++)
    for(let n=0;n<count;n++)assert.equal(e.slot(n,count,count),n)
})

test('exact boundaries at the full native pose range and independent clock ids',()=>{
  for (let count=1;count<=4096;count++)
    for (const n of [0,Math.floor(count/2),count-1]) assert.equal(life.slot([n,count],count),n)
  const clocks = Array.from({length:64},(_,i)=>({id:'c'+i,modulus:64,step:1,offset:i}))
  assert.equal(Object.keys(life.sample(clocks,0)).length,64)
  assert.deepEqual(life.sample(clocks,1).c63,[0n,64n])
  assert.deepEqual(life.sample([],0),{})
})

test('reject invalid samples, clocks and slots before JS coercion can wrap inputs',async()=>{
  for(const t of [-1,1.2,NaN,'2',-1n,last+1n,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>life.sample([],t),/Sample/)
  const c={id:'water',modulus:9,step:1,offset:2}
  for (const invalid of [{modulus:0},{modulus:2**32},{step:9},{step:0.1},{offset:9},{offset:-1},{id:'__proto__'}])
    assert.throws(()=>life.sample([{...c,...invalid}],0))
  assert.throws(()=>life.sample([c,c],0),/distinct/)
  assert.throws(()=>life.sample(Array(65).fill(c),0),/64/)
  for(const turn of [[0,0],[1,1],[9,8],[-1n,8n],[1n,1n<<32n],[1,2.1],null,[0]])
    assert.throws(()=>life.slot(turn,8))
  for (const count of [0,4097,-1,2**32+1,1.3]) assert.throws(()=>life.slot([0,1],count))
  await assert.rejects(createRuntime(Uint8Array.of(0,97,115,109,1,0,0,0)),/Missing/)
})

test('raw ABI rejects zero divisors and malformed operands without a trap',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(bytes)
  assert.equal(e.phase(2n,0,0,0),-1)
  assert.equal(e.phase(0n,9,9,0),-1)
  assert.equal(e.phase(0n,9,1,9),-1)
  assert.equal(e.slot(0,0,8),-1)
  assert.equal(e.slot(0,3,4097),-1)
  assert.equal(e.slot(0,3,0),-1)
})
