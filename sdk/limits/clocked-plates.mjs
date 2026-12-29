import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {splitClocked,openClocked} from './clocked.mjs'
import {open} from '../core.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const exe=fileURLToPath(new URL('./out/clocked-check',import.meta.url))
const paths=process.argv.slice(2)
assert(paths.length,'Pass original uncompressed LFB1 plates')
const dir=mkdtempSync(join(tmpdir(),'clocked-print-'))
const ctl=join(dir,'control.lfb'),body=join(dir,'group.spg')
try{
  for(const path of paths){
    const src=readFileSync(path)
    const wire=await splitClocked(src,life)
    writeFileSync(ctl,wire.control);writeFileSync(body,wire.group)
    const s=await openClocked(wire,life),r=s.renderer()
    const original=await open(src,{life}),ref=await original.createRenderer()
    const requests=[{sample:0},{sample:3599},{sample:(1n<<64n)-1n},
      {sample:617,phases:Object.fromEntries(s.clocks.map((k,i)=>[k,[i+1,67]]))}]
    for(const q of requests){
      const expected=Buffer.from(ref.draw(q))
      assert(expected.equals(Buffer.from(await r.draw(q))),path)
      const inputs=s.clocks.flatMap(k=>q.phases?.[k]??[0,0])
      const run=spawnSync(exe,[ctl,body,q.sample,...inputs].map(String),{stdio:['ignore','pipe','pipe'],maxBuffer:expected.length+4096})
      assert.ifError(run.error)
      assert.equal(run.status,0,run.stderr.toString())
      assert(expected.equals(run.stdout),path)
      const o=s.inspect(q)
      assert.deepEqual(o.events,ref.events(q))
      const mask=s.eventNames.reduce((v,name,i)=>o.events.includes(name)?v|1n<<BigInt(i):v,0n)
      assert.deepEqual(run.stderr.toString().trim().split(/\s+/).map(BigInt),[mask,o.next??0n,o.layers,o.edges])
    }
    console.log(JSON.stringify({path,source:src.length,control:wire.control.length,group:wire.group.length,requests:requests.length}))
    r.close();ref.close();original.close()
  }
}finally{rmSync(dir,{recursive:true,force:true})}
