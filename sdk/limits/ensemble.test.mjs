import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {encodeTrack} from './schedule.mjs'
import {ensemble} from './ensemble.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const meta={width:3,height:1,hz:60,background:0xff000000}
const run=(ink,keys,overrides)=>encodeTrack({...meta,ink:0xff000000+ink,...overrides},keys)
const top=run(2,[[0,[]],[2,[1,3]],[4,[]]])
const lower=run(1,[[0,[0,3]],[1,[0,2]],[3,[2,3]]])
test('direct seek retains lower layers at independent page transitions',async()=>{
  const s=ensemble([lower,top],{pageKeys:2})
  assert.equal(s.nextChange(0),1n)
  assert.equal(s.nextChange(3),4n)
  assert.equal(s.nextChange(4),null)
  const r=s.renderer(life)
  for(const [sample,expected] of [[4,[0,0,1]],[1,[1,1,0]],[2,[1,2,2]],[3,[0,2,2]],[0,[1,1,1]],[2n**64n-1n,[0,0,1]]]){
    assert.deepEqual([...await r.draw(sample)].filter((_,i)=>!(i%4)),expected)
  }
  r.close()
  await assert.rejects(r.draw(0))
})
test('reject incompatible, malformed, excessive storage and work before drawing',()=>{
  assert.throws(()=>ensemble([]))
  assert.throws(()=>ensemble([lower,run(3,[[0,[]]],{width:4})]))
  assert.throws(()=>ensemble([lower,top.slice(0,-1)]))
  assert.throws(()=>ensemble(Array(65).fill(lower)))
  assert.throws(()=>ensemble([lower,top],{maxBytes:lower.length+top.length-1}))
  assert.throws(()=>ensemble([lower,top],{maxWrites:2}))
})
test('all 64 layers can turn independently without cross-product baking',async()=>{
  const s=ensemble(Array.from({length:64},(_,i)=>run(i+1,[[0,[]],[i+1,[1,2]]])))
  const r=s.renderer(life)
  for(const t of [64,7,30,1,0,63])assert.equal((await r.draw(t))[4],t)
  r.close()
})
test('a short final page uses its actual pose count',async()=>{
  const keys=[[0,[]],[1,[0,1]],[2,[1,2]],[3,[2,3]],[4,[0,3]]]
  const r=ensemble([run(9,keys)],{pageKeys:3}).renderer(life)
  assert.equal((await r.draw(4))[0],9)
  r.close()
})

const trio=[
  run(1,[[0,[0,3]],[2,[0,1]],[4,[2,3]]]),
  run(2,[[0,[]],[2,[1,3]],[4,[]]]),
  run(3,[[0,[1,2]],[3,[]],[5,[0,1]]])
]
const options={groups:[0,0,1],periods:[6,7],pageKeys:2,
  events:[{group:0,start:2,end:4},{group:1,start:0,end:3},{group:1,start:0,end:7}]}
test('scene reservations cover pending opens, failed replacement, close and retries',async()=>{
  const scene=ensemble(trio,{...options,maxResidentBytes:264})
  const a=scene.renderer(life),b=scene.renderer(life)
  const pending=a.draw(0)
  assert.equal(scene.residentBytes,172)
  await assert.rejects(b.draw(0),/resident/)
  await pending
  await a.draw(5)
  assert.equal(scene.residentBytes,144)
  await assert.rejects(b.draw(5),/resident/)
  a.close()
  assert.equal(scene.residentBytes,0)
  const loading=b.draw(5)
  b.close()
  await assert.rejects(loading,/closed/)
  assert.equal(scene.residentBytes,0)
  await assert.rejects(scene.renderer(new Uint8Array(1)).draw(0))
  assert.equal(scene.residentBytes,0)
  const tight=ensemble(trio,{...options,maxResidentBytes:171})
  const r=tight.renderer(life)
  await r.draw(5)
  await assert.rejects(r.draw(0),/resident/)
  assert.equal(tight.residentBytes,144)
  await r.draw(5)
  r.close()
})
test('unreachable keys, invalid intervals and partial clocks',()=>{
  for(const opt of [{groups:[0,0,3]},{periods:[4,7]},{events:[{group:0,start:4,end:7}]},
    {events:[{group:0,start:1,end:1}]},{periods:[0,2**32]},{maxResidentBytes:2**26}]){
    assert.throws(()=>ensemble(trio,{...options,...opt}))
  }
  const s=ensemble(trio,options)
  for(const p of [[[1,1]],[[0,0]],[[-1,3]],[[1,2**32]],[null,null,null]])assert.throws(()=>s.inspect(0,p))
  assert.throws(()=>ensemble(trio).inspect(0,[[1,2]]))
  const max=2n**64n-1n
  const t=ensemble([run(4,[[0,[]],[max,[0,1]]])],{events:[{group:0,start:0,end:max}]})
  assert.equal(t.nextChange(0),max)
  assert.equal(t.inspect(0).edges,1n)
  assert.equal(t.inspect(max).bits,0n)
  assert.equal(t.nextChange(max),null)
})
test('all group positions, exact overrides, event edges and pixels against fresh native and Wasm draws',async()=>{
  const {spawnSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  const proc=spawnSync(fileURLToPath(new URL('./out/ensemble-check',import.meta.url)),[],{encoding:'utf8'})
  assert.equal(proc.status,0,proc.stderr)
  const lines=proc.stdout.trim().split('\n')
  const s=ensemble(trio,{...options,maxResidentBytes:172})
  const max=2n**64n-1n
  for(const phases of [[],[[1,3]],[[1,3],[4294967294,4294967295]]]){
    function model(t){
      const a=phases.length?2:Number(t%6n),b=phases.length===2?6:Number(t%7n)
      const pixels=a<2?[1,1,1]:a<4?[1,2,2]:[0,0,1]
      if(b<3)pixels[1]=3
      if(b>=5)pixels[0]=3
      return {pixels,first:Math.floor(a/2),last:b<3?0:b<5?1:2,bits:4+(a>=2&&a<4?1:0)+(b<3?2:0)}
    }
    for(let i=42;i>=0;i--){
      const t=i===42?max:BigInt(i*13%42)
      const expected=model(t)
      let next=null,layers=0,edges=0
      for(let j=t+1n;j<=max&&j<=t+42n;j++){
        const future=model(j)
        layers=(future.first!==expected.first?3:0)|(future.last!==expected.last?4:0)
        edges=expected.bits^future.bits
        if(layers||edges){next=j;break}
      }
      const obs=s.inspect(t,phases)
      assert.deepEqual([obs.bits,obs.next,obs.layers,obs.edges],[BigInt(expected.bits),next,BigInt(layers),BigInt(edges)])
      const r=s.renderer(life)
      const pixels=[...await r.draw(t,undefined,phases)].filter((_,j)=>!(j%4))
      assert.deepEqual(pixels,expected.pixels)
      assert.equal(lines.shift(),[obs.bits,next??0,layers,edges,s.residentBytes,...pixels].join(' '))
      r.close()
    }
  }
  assert.equal(lines.length,0)
})
test('a dense layer can borrow unused work from an empty neighbour',async()=>{
  const base=run(4,[[0,[0,3]],[1,[0,2]]])
  const empty=run(9,[[0,[]]])
  const set=ensemble([base,empty],{maxWrites:3})
  const r=set.renderer(life)
  assert.equal((await r.draw(0))[8],4)
  assert.equal((await r.draw(1))[8],0)
  assert.throws(()=>ensemble([base,top],{maxWrites:4}))
  r.close()
})

test('all rendering strategies agree on changing spans, supplied buffers and empty layers',async()=>{
  const scene=ensemble(trio,options)
  for(const strategy of ['cached','selected','paged']){
    const r=scene.renderer(life,{strategy})
    const dst=new Uint8Array(16).fill(192)
    for(const [t,colours] of [[5,[3,0,1]],[0,[1,3,1]],[0,[1,3,1]],[2,[1,3,2]],[3,[1,2,2]]]){
      assert.equal(await r.draw(t,dst),dst)
      assert.deepEqual([dst[0],dst[4],dst[8],dst[12]],[...colours,192])
    }
    const borrowed=await r.draw(0)
    await assert.rejects(r.draw(0,borrowed),/caller-owned/)
    await assert.rejects(r.draw(3,new Uint8Array(11)),/caller-owned/)
    assert.equal(r.stats.opens,strategy==='paged'?2:1)
    if(strategy==='cached')assert(r.stats.hits>=3)
    r.close()
  }
  assert.throws(()=>scene.renderer(life,{strategy:'unchecked'}))
  const empty=ensemble([run(4,[[0,[]]])]).renderer(life)
  assert.deepEqual([...await empty.draw(0)],[0,0,0,255,0,0,0,255,0,0,0,255])
  empty.close()
})

test('Blood rejects invalid runs before clearing even the first pixel',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  e.__wasm_call_ctors?.()
  const p=e.memory.grow(1)*65536
  const pixels=new Uint32Array(e.memory.buffer,p,6)
  const runs=new Uint32Array(e.memory.buffer,p+24,4)
  pixels.fill(17)
  for(const bad of [[0,2,3,4],[0,2,1,2],[0,1,1720,1724],[0,1,1722,1722],[0,1,3440,3441]]){
    runs.set(bad)
    assert.equal(e.program_ink(p,6,3,0xff000000,0xffffffff,p+24,4),0)
    assert(pixels.every(n=>n===17))
  }
  runs.set([0,2,1722,1723])
  assert.equal(e.program_ink(p,6,3,0xff000000,0xffffffff,p+24,4),1)
  assert.deepEqual([...pixels],[0xffffffff,0xffffffff,0xff000000,0xff000000,0xff000000,0xffffffff])
})

test('auto downgrades the pose cache when the host lowers its scratch limit',async()=>{
  const s=ensemble(trio,options)
  assert.equal(s.cachedBytes,24)
  assert.equal(s.selectedBytes,8)
  const a=s.renderer(life,{maxScratchBytes:8})
  assert.equal(a.stats.strategy,'selected')
  assert.equal((await a.draw(5))[0],3)
  assert.equal(a.stats.scratchBytes,8)
  a.close()
  assert.throws(()=>s.renderer(life,{maxScratchBytes:7}),/scratch/)
  assert.throws(()=>s.renderer(life,{strategy:'cached',maxScratchBytes:23}),/scratch/)
})

test('each sparse view retains its opaque ground through page changes and reveals',async()=>{
  for(const strategy of ['selected','cached','paged']){
    const s=ensemble([top],{pageKeys:1})
    const ground=new Uint8Array([9,0,0,255,8,0,0,255,7,0,0,255])
    const r=s.renderer(life,{strategy,ground})
    ground.fill(0)
    for(const [sample,expected] of [[2,[9,2,2]],[3,[9,2,2]],[4,[9,8,7]],[0,[9,8,7]],[2,[9,2,2]]])
      assert.deepEqual([...await r.draw(sample)].filter((_,i)=>!(i%4)),expected)
    r.close()
    assert.throws(()=>s.renderer(life,{strategy,ground}),/ground/)
    assert.throws(()=>s.renderer(life,{strategy,ground:ground.slice(1)}),/ground/)
  }
})
