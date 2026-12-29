import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {packGroup,openGroup} from './group.mjs'
import {splitPlate} from './split.mjs'
import {open} from '../core.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const exe=fileURLToPath(new URL('./out/group-sample',import.meta.url))
const samples=[0,1,2,3,4,5,6,7,8,9,10,11,126,127,128,129,130,131,3599,0,617,2183,3598,2n**64n-1n]
const dir=mkdtempSync(join(tmpdir(),'compare-spg-'))
const file=join(dir,'plate.spg')
function report(times){
  const n=times.length,first=times[0]
  times.sort((a,b)=>a-b)
  return {first,median:times[Math.floor(n/2)],p95:times[Math.ceil(n*.95)-1],
    mean:Math.round(times.reduce((a,b)=>a+b)/n)}
}
async function run(path){
  const src=readFileSync(path)
  const {inputs,groups,periods}=await splitPlate(src,life)
  const data=packGroup(inputs,{groups,periods})
  const scene=openGroup(data,{pageKeys:128})
  const original=await open(src,{life}),ref=await original.createRenderer()
  const check=(frame,i)=>assert(frame.equals(Buffer.from(ref.draw({sample:samples[i]}))),'Mismatch '+samples[i])
  const dst=Buffer.alloc(original.info.width*original.info.height*4)
  const out={samples:samples.length,tracks:inputs.length}
  writeFileSync(file,data)
  for(const strategy of ['direct','paged']){
    const env={...process.env,SPT_MEASURE:'1'}
    delete env.SPT_REFERENCE
    if(strategy==='paged')env.SPT_REFERENCE='1'
    const result=spawnSync(exe,[file,33554432,128,64000000,...samples].map(String),
      {env,stdio:['ignore','pipe','pipe'],maxBuffer:dst.length*samples.length+4096})
    assert.ifError(result.error)
    assert.equal(result.status,0,result.stderr.toString())
    assert.equal(result.stdout.length,dst.length*samples.length)
    for(let i=0;i<samples.length;i++)check(result.stdout.subarray(i*dst.length,(i+1)*dst.length),i)
    const costs=result.stderr.toString().trim().split('\n').map(l=>Number(l.split(' ')[0]))
    assert.equal(costs.length,samples.length)
    out['native_'+strategy]={cpuUs:report(costs)}
  }
  for(const strategy of ['cached','selected','paged']){
    const r=scene.renderer(life,{strategy}),times=[]
    for(const [i,t] of samples.entries()){
      const start=performance.now()
      const frame=await r.draw(t,dst)
      times.push(Math.round((performance.now()-start)*1000))
      assert.equal(frame,dst)
      check(frame,i)
    }
    out['wasm_'+strategy]={wallUs:report(times),...r.stats}
    r.close()
    assert.equal(scene.residentBytes,0)
  }
  ref.close();original.close()
  console.log(JSON.stringify(out))
}
try{
  assert(process.argv.length>2,'Pass one or more LFB1 plates')
  for(const path of process.argv.slice(2))await run(path)
}finally{rmSync(dir,{recursive:true,force:true})}
