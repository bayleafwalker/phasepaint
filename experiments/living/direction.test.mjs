import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,copyFileSync,mkdtempSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {glasswater,drivers as glasswaterDrivers} from './crossing/glasswater.mjs'
import {binding,locationFor} from './library.mjs'
import {readCollection} from './collection.mjs'
import {beacon} from './beacon.mjs'
import {prepare,render} from './render.mjs'
import {ferry,ferryDrivers} from './ferry/scene.mjs'
import {driversFor,sample,activeEvents} from './drivers.mjs'
import {director,recorder,identity,readTake,frameAt,owners} from './direction.mjs'
import {openProgram} from './lifeblood/program.mjs'
const file=path=>readFileSync(new URL(path,import.meta.url))
const reed=JSON.parse(file('scene.json'))
const first=sample(reed,0)

test('release from hold preserves an off-grid input at arbitrary host times',()=>{
  const d=director()
  const t=9007199254740991n
  const base=sample(reed,t)
  d.set('sway',[1n,7n],base,true)
  assert.deepEqual(d.at(first),{...first,sway:[1n,7n]})
  d.set('sway',[1n,7n],base,false)
  assert.deepEqual(d.at(base).sway,[1n,7n])
  assert.deepEqual(d.at(sample(reed,t+1n)).sway,[104n,679n])
  assert.throws(()=>d.set('other',[0n,1n],base,false),/Unknown/)
  assert.throws(()=>d.set('sway',[0n,0n],base,false),/positive/)
  d.reset();assert.deepEqual(d.at(base),base)
})

test('takes bind to the exact scene, validate every frame and seek without interpolation',async()=>{
  const hash=await identity(reed),r=recorder(reed,hash)
  r.append(0,first);r.append(80,sample(reed,21));r.append(80,sample(reed,22))
  assert.throws(()=>r.append(4,first),/time/)
  const data=r.finish(),encoded=JSON.stringify(data)
  const t=readTake(encoded,reed,hash)
  assert.equal(t.frames.length,2)
  assert.deepEqual(render(reed,frameAt(t,79)),render(reed,first))
  assert.deepEqual(render(reed,frameAt(t,80)),render(reed,sample(reed,22)))
  for(const patch of [{hash:'wrong'},{clocks:['glow','sway']},{frames:[]},{frames:[[0,2,2,0,1]]},
    {frames:[[0,0,1,1,2],[0,0,1,1,2]]},{frames:[[0,0,1,0,4294967296]]}]){
    assert.throws(()=>readTake(JSON.stringify({...data,...patch}),reed,hash))
  }
})

test('pixel inspector identifies overlapping paint in visible order',()=>{
  const scene=prepare(beacon())
  const stack=owners(scene,sample(scene,0),70,8)
  assert.equal(stack[0].id,'bar-70')
  assert.equal(stack.at(-1).id,'air')
  assert.equal(owners(scene,sample(scene,0),68,8)[0].id,'beam')
  assert.throws(()=>owners(scene,first,96,0),/outside/)
})

test('authored ferry timings accompany the painting',()=>assert.deepEqual(driversFor(ferry()),ferryDrivers))
for(const scene of [reed,beacon(),ferry(),glasswater()]){
  test(scene.id+' supplied phases match source pixels and event ids across readers',async t=>{
    const path=locationFor(scene.id)
    const folder=mkdtempSync(join(tmpdir(),'phasepaint-replay-'))
    t.after(()=>rmSync(folder,{recursive:true,force:true}))
    copyFileSync(fileURLToPath(new URL(path,import.meta.url)),join(folder,'demo.qfp.gz'))
    const pack=gunzipSync(file(path))
    const program=await openProgram(file('lifeblood/life.wasm'),pack)
    assert.equal(program.clockCount,scene.clocks.length)
    for(const n of [0,1,2,3,7,9,10,11,4294967294]){
      const ratios=scene.clocks.map((_,i)=>[n, n>11?4294967295:12+i])
      if(n===2&&scene.id==='north-mole')ratios[0]=[2,5]
      if(n===3&&scene.id==='reed-light')ratios[1]=[32,163]
      const phases=Object.fromEntries(scene.clocks.map((c,i)=>[c.id,ratios[i]]))
      const expected=render(scene,phases),events=activeEvents(scene,phases)
      assert.deepEqual(program.drawPhases(ratios),expected)
      assert.deepEqual(program.eventsAtPhases(ratios),events)
      if(process.env.PLAYER){
        const env={...process.env,PP_PACK_DIR:folder}
        const cli=op=>execFileSync(process.env.PLAYER,[op,"demo",...ratios.flat().map(String)],{env,timeout:10000})
        assert.deepEqual(cli('--draw-phases'),Buffer.from(expected))
        assert.deepEqual(cli('--events-phases').toString().trim().split('\n').filter(Boolean),events)
      }
    }
  })
}

test('all packaged paintings bind their named clock order to the distributed bytes',async()=>{
  const collection=await readCollection(file('paintings.living'))
  assert.equal(JSON.stringify(collection),JSON.stringify([reed,beacon(),ferry(),glasswater()]))
  assert.deepEqual(driversFor(glasswater()),glasswaterDrivers)
  const registry=JSON.parse(file('programs.json'))
  for(const scene of [reed,beacon(),ferry(),glasswater()]){
    const bytes=file(locationFor(scene.id))
    assert.deepEqual(await binding(scene,bytes),registry[scene.id])
    bytes[0]^=1
    assert.notDeepEqual(await binding(scene,bytes),registry[scene.id])
  }
  assert.throws(()=>locationFor('__proto__'))
})

test('streamed cells include event-only boundaries and stop before oversized products',async()=>{
  const {boundaryInputs,enumerateBoundaryFrames}=await import('./phase-proof.mjs')
  const s=beacon()
  assert.deepEqual([...boundaryInputs(s)],enumerateBoundaryFrames(s).frames.map(f=>f.phases))
  assert.throws(()=>boundaryInputs(ferry(),6143).next(),/boundary product/)
  assert.throws(()=>boundaryInputs(ferry(),65537).next(),/maxCells/)
})
