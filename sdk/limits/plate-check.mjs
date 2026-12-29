import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {splitPlate} from './split.mjs'
import {openGroup,packGroup} from './group.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {open} from '../core.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
for(const path of process.argv.slice(2)){
  const bytes=readFileSync(path)
  const {inputs,groups,periods}=await splitPlate(bytes,life)
  const wire=packGroup(inputs,{groups,periods})
  const s=openGroup(wire,{pageKeys:128})
  const scene=await open(bytes,{life}),reference=await scene.createRenderer()
  const r=s.renderer(life)
  let peak=0
  const samples=[3599,0,617,128,127,129,1800,3600,2n**64n-1n]
  const work=mkdtempSync(join(tmpdir(),'spt-compare-'))
  const file=join(work,'plate.spg')
  let native
  try{
    writeFileSync(file,wire)
    native=spawnSync(fileURLToPath(new URL('./out/group-sample',import.meta.url)),
      [file,33554432,128,64000000,...samples].map(String),{stdio:['ignore','pipe','pipe'],maxBuffer:48*1024**2})
  }finally{rmSync(work,{recursive:true,force:true})}
  assert.ifError(native.error)
  assert.equal(native.status,0,native.stderr.toString())
  const rows=native.stderr.toString().trim().split('\n')
  let offset=0
  for(const sample of samples){
    const rgba=await r.draw(sample)
    assert(Buffer.from(rgba).equals(Buffer.from(reference.draw({sample}))),'Mismatch at '+sample)
    const obs=s.inspect(sample)
    assert.equal(rows.shift(),[obs.bits,obs.next??0,obs.layers,obs.edges,s.residentBytes].join(' '))
    assert(native.stdout.subarray(offset,offset+rgba.length).equals(Buffer.from(rgba)),'Native mismatch at '+sample)
    offset+=rgba.length
    peak=Math.max(peak,s.residentBytes)
  }
  assert.equal(offset,native.stdout.length)
  console.log({path,tracks:inputs.length,groups:periods.length,storage:inputs.reduce((a,b)=>a+b.length,0),peak,matched:samples.length})
  r.close();reference.close();scene.close()
}
