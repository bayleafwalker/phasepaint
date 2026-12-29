import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {splitPlate} from './split.mjs'
import {openGroup,packGroup} from './group.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {open} from '../core.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const paths=process.argv.slice(2)
assert(paths.length,'Provide at least one plate')
for(const path of paths){
  const bytes=readFileSync(path)
  const {inputs,groups,periods}=await splitPlate(bytes,life)
  const wire=packGroup(inputs,{groups,periods})
  const s=openGroup(wire,{pageKeys:128})
  const scene=await open(bytes,{life}),reference=await scene.createRenderer()
  let peak=0
  const samples=[3599,0,617,128,127,129,1800,3600,2n**64n-1n]
  const work=mkdtempSync(join(tmpdir(),'spt-compare-'))
  const file=join(work,'plate.spg')
  // Enumerate the actual page transitions instead of assuming they
  // happen at pageKeys. Dense spans can cut a page earlier.
  const cuts=new Set(samples.map(BigInt))
  let pages=0
  for(const [i,input] of inputs.entries()){
    const data=new DataView(input.buffer,input.byteOffset,input.byteLength)
    const keys=data.getUint32(24,true)
    const stamp=j=>data.getBigUint64(32+12*j,true)
    let previous=-1
    for(let j=0;j<keys;j++){
      const slot=s.inspect(stamp(j)).slots[i]
      assert.equal(slot.index,j)
      if(slot.page!==previous){
        pages++
        cuts.add(stamp(j))
        if(j)cuts.add(stamp(j-1))
        previous=slot.page
      }
    }
    cuts.add(stamp(keys-1))
  }
  try{
    writeFileSync(file,wire)
    for(const sample of [...cuts].reverse()){
      const native=spawnSync(fileURLToPath(new URL('./out/group-sample',import.meta.url)),
        [file,33554432,128,64000000,sample].map(String),{stdio:['ignore','pipe','pipe'],maxBuffer:6*1024**2})
      assert.ifError(native.error)
      assert.equal(native.status,0,native.stderr.toString())
      const r=s.renderer(life)
      const rgba=await r.draw(sample)
      assert(Buffer.from(rgba).equals(Buffer.from(reference.draw({sample}))),'Mismatch at '+sample)
      const obs=s.inspect(sample)
      assert.equal(native.stderr.toString().trim(),[obs.bits,obs.next??0,obs.layers,obs.edges,s.residentBytes].join(' '))
      assert(native.stdout.equals(Buffer.from(rgba)),'Native mismatch at '+sample)
      peak=Math.max(peak,s.residentBytes)
      r.close()
      assert.equal(s.residentBytes,0)
    }
  }finally{rmSync(work,{recursive:true,force:true})}
  console.log(JSON.stringify({path,tracks:inputs.length,groups:periods.length,pages,storage:inputs.reduce((a,b)=>a+b.length,0),peak,matched:cuts.size}))
  reference.close();scene.close()
}
