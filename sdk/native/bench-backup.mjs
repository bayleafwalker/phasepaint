// Run from the repository root. Vary recordings even for repeated paintings.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fixtures} from '../portable-check.mjs'
import {packMedia} from '../media/index.mjs'
import {openEdition} from '../request.mjs'
import {compileTake} from '../take.mjs'
import {galleryBackup} from '../gallery-backup.mjs'

const [root,...runners]=process.argv.slice(2)
fixtures(root)
const read=name=>readFileSync(join(root,name+'.pp'))
const inputs={life:readFileSync('experiments/living/lifeblood/life.wasm'),indexed:readFileSync('web/runtime-fast.wasm')}
const mole=readFileSync('experiments/living/lifeblood/programs/north-mole.qfp.gz')
const file=join(root,'bench.zip')
console.log('runner fixture members wire_B median_CPU_ms median_wall_ms extra_heap_B allocations RSS_KiB frame_CPU_ms frame_wall_ms')
for(const [label,names,counts] of [
  ['shared',['lfb'],[1,5,32,128]],
  ['distinct',['new'],[5,128]],
  ['mixed',['pn','lfd','lfb','qfp2','qfp1'],[5,32,128]],
  ['dense',['qfp2'],[1,5,64]]
]){
  const entries=[]
  const scenes=new Map()
  let first
  for(let i=0;i<counts.at(-1);i++){
    const name=names[i%names.length]
    const id=name==='new'?'view'+i:name
    if(!scenes.has(id)){
      const source=name==='new'?await packMedia(mole,{title:id}):read(name)
      scenes.set(id,{source,scene:await openEdition(source,inputs)})
    }
    const {source,scene}=scenes.get(id)
    const take=compileTake(scene,[{us:0,request:{sample:BigInt(i),outputWidth:96,outputHeight:48}}])
    entries.push({source,take,key:String(i),timeUs:i*1001})
    if(counts.includes(entries.length))for(const shared of [false,true]){
      if(shared&&(name==='new'||entries.length<=names.length))continue
      const blob=await galleryBackup(entries,undefined,{shared})
      writeFileSync(file,new Uint8Array(await blob.arrayBuffer()))
      for(const runner of runners){
        if(shared&&runner.endsWith('/baseline'))continue
        const result=execFileSync(runner,[file,String(entries.length),shared?label+'-ref':label],{encoding:'utf8'})
        // For shared inputs, adding performances cannot require a new
        // painting allocation. The optional old build is a comparison.
        if(runner.endsWith('/current')&&label!=='distinct'){
          const [,rows,,,,heap,allocs]=result.trim().split(' ')
          const cost={heap,allocs}
          if(!first)first=cost
          else assert.deepEqual(cost,first,label+' repeated scene costs at '+rows)
        }
        console.log(runner.split('/').at(-1),result.trim())
      }
    }
    if(name==='new'){scene.close();scenes.delete(id)}
  }
  for(const {scene} of scenes.values())scene.close()
}
