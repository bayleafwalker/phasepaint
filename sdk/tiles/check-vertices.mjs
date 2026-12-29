// Check every pose, including runs absent from the temporal witnesses.
import {readFileSync as file} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {edition,crc} from './edition.mjs'
const wasm=file('experiments/living/lifeblood/life.wasm')
const root=process.argv[2]
const print=edition(file(join(root,'edition.pt')))
let total=0,fixed=0
for(const [i,tile] of print.tiles.entries()){
  const data=file(join(root,i+'.lfb'))
  assert.equal(crc(data),tile.raw)
  const p=await openProgram(wasm,data)
  const words=new Uint32Array(p.copyProgram().buffer)
  const prefix=p.foundation?.layers??0
  const indices=new Uint8Array(p.width*p.height)
  const plan=p.vertexPlan(prefix),packed=p.copyVertices(prefix)
  assert.equal(plan.bytes,packed.byteLength)
  let at=8+3*words[4]+54*words[6],cursor=0
  for(let layer=0;layer<words[5];layer++){
    const end=words[at+3+words[at+2]]
    for(let j=words[at+3];j<end;j+=2){
      const start=words[j],length=words[j+1]-start
      const x=start%1720,y=Math.floor(start/1720)
      total++
      if(layer<prefix){
        indices.fill(layer+1,y*p.width+x,y*p.width+x+length)
        fixed++
      }else{
        const byteOffset=j*2+plan.offsets[layer]
        if(byteOffset!==4*cursor)throw Error('Vertex offset '+[i,layer,j])
        const v=packed[cursor++]
        if((v&2047)!==x||((v>>>11)&1023)!==y||v>>>21!==length)
          throw Error('Run mismatch '+[i,layer,j])
      }
    }
    at=end
  }
  assert.equal(cursor,packed.length)
  if(prefix)assert.deepEqual(p.copyFoundation(),indices)
}
console.log(root,{total,fixed,vertices:total-fixed})
