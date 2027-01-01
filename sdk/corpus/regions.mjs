// Derive the cut with the range reader, but take pixel witnesses from
// the complete painting, which has no knowledge of the spatial index.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {painting} from '../panorama/painting.mjs'
import {openRegions,packRegions} from '../panorama/regions.mjs'
import {openEdition} from '../request.mjs'

const write=(name,bytes)=>writeFileSync(join(process.argv[2],name),bytes)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const original=painting(),bytes=await packRegions(original)
const scene=await openEdition(original),renderer=await scene.createRenderer()
write('regional.pi',bytes)
const cases=[]
for(const [name,crop,size,sample,phases] of [
  ['water',[23920,18360,10240,5600],[256,140],0n,{}],
  ['held',[23920,18360,10240,5600],[256,140],0n,{boat:[1,2]}],
  ['late',[23920,18360,10240,5600],[256,140],(1n<<64n)-1n,{tide:[1,3]}],
  ['corner',[68768,28768,32,32],[32,32],617n,{}],
  ['overview',[0,0,68800,28800],[344,144],1440n,{}]
]){
  const [x,y,width,height]=crop,[outputWidth,outputHeight]=size
  const q={viewport:{x,y,width,height},outputWidth,outputHeight,sample,phases}
  const reads=[]
  const index=await openRegions({length:bytes.length,read:(at,n)=>{
    reads.push([at,n])
    return bytes.subarray(at,at+n)
  }})
  const {media,record}=await index.region(q)
  if(name==='overview')assert.deepEqual(Buffer.from(media),Buffer.from(original))
  write(name+'.pr',record)
  cases.push({name,crop,reads,request256:digest(record),cut256:digest(media),
    rgba256:digest(renderer.draw(q))})
}
assert.notEqual(cases[0].rgba256,cases[1].rgba256)
renderer.close()
scene.close()
write('regions.json',JSON.stringify({input256:digest(bytes),cases},null,2)+'\n')
