import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {material,openPainting,resolve,restore} from './light.mjs'

test('moving wet ink keeps one exposure across geometry and reflection',{skip:!process.env.PY},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'receiver-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'pond.maplight')
  execFileSync(process.env.PY,[new URL('../maps/test_receiver.py',import.meta.url).pathname,'--fixture',file],{stdio:'inherit'})
  const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
  const bytes=readFileSync(file)
  const {pack,materials:p,source}=await openPainting(wasm,new Blob([bytes]))
  const reflected=p.inks.find(m=>m.name==='mirror-wet-0')
  const original=p.inks[reflected.follow]
  assert.equal(original.name,'wet-0')
  assert.equal(original.wet,.2)
  assert.notDeepEqual(original.base,reflected.base)
  Object.assign(original,{gains:[.6,1,1.3],delay:60,cycle:'clock-4',weather:'rain'})
  p.weather='cloud'
  const restored=restore(pack,JSON.stringify(p)).project
  assert.deepEqual(restored,p)
  const slots=new Set()
  for(let i=0;i<60;i++){
    restored.sample=String(i)
    restored.minute=i*24
    const colors=resolve(pack,restored)
    const a=colors[original.id],b=colors[reflected.id]
    slots.add(b.slot)
    assert.equal(a.slot,b.slot)
    for(let k=0;k<3;k++)
      assert(Math.abs(a.linear[k]/original.base[k]-b.linear[k]/reflected.base[k])<1e-10)
    const owner=pack.owners(BigInt(i))
    assert.equal(owner[8*64+25],original.id)
    assert.equal(owner[23*64+25],reflected.id)
    assert.notEqual(owner[23*64+28],reflected.id)
  }
  assert.equal(slots.size,3)
  assert.equal(material(p,reflected.id).delay,60)
  for(const id of [reflected.id,0.5,-1,p.inks.length,null]){
    const q=structuredClone(p)
    q.inks[reflected.id].follow=id
    assert.throws(()=>resolve(pack,q),/reflection source/)
  }
  p.inks[original.id].follow=0
  assert.throws(()=>resolve(pack,p),/reflection source/)
  // Re-sign the corrupted header so the semantic validation must do the work.
  source.inks[reflected.id].follow=0
  const body=Buffer.from(JSON.stringify(source))
  const prefix=Buffer.from(bytes.subarray(0,8))
  prefix.writeUInt32LE(body.length,4)
  const bad=new Blob([prefix,body,createHash('sha256').update(body).digest(),bytes.subarray(40+bytes.readUInt32LE(4))])
  await assert.rejects(openPainting(wasm,bad),/Map room reflection source/)
})
