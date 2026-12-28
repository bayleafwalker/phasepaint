import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectPlate,verifyPlate,encodeMask,decodeMask,importPlate} from './assets.mjs'
import {render} from './render.mjs'
function fixture(width,height){
  const scene={version:1,id:'ridge',width,height,hz:12,clocks:[],events:[],
    layers:[{id:'air',kind:'plate',rect:[0,0,width,height],color:'#141722'}]}
  const data=render(scene,0)
  return {scene,image:{width,height,data}}
}
test('exact mask bits and first-use material order survive plate lowering',()=>{
  const {scene,image}=fixture(7,3)
  for(const i of [1,2,8,9,15,16])image.data.set([235,109,91,255],4*i)
  const report=inspectPlate(image)
  verifyPlate(image,report)
  assert.deepEqual(report.materials.map(m=>[m.bank,m.pixels]),[[0,15],[1,6]])
  for(const m of report.materials){
    const bits=Buffer.from(m.mask,'base64')
    assert.deepEqual(encodeMask(decodeMask(bits,21)),bits)
  }
  const cooked=importPlate(scene,image)
  assert.equal(cooked.layers.length,2)
  assert.deepEqual(render(cooked,0),image.data)
  report.materials[1].mask=''
  assert.throws(()=>verifyPlate(image,report),/mismatch/)
})
test('invalid inputs never silently lose exact coverage',()=>{
  const {scene,image}=fixture(21,8)
  for(let i=0;i<168;i+=2)image.data[4*i]=77
  assert.throws(()=>importPlate(scene,image),/budget/)
  const compact=importPlate(scene,image,true)
  assert.equal(compact.layers[1].kind,'mask')
  assert.deepEqual(render(compact,0),image.data)
  assert.throws(()=>importPlate(scene,{...image,width:1}),/dimensions/)
  assert.throws(()=>encodeMask([1]),/Nonbinary/)
  assert.throws(()=>decodeMask([1],1),/padding/)
  assert.throws(()=>decodeMask([],5),/dimensions/)
  image.data[3]=0
  assert.throws(()=>inspectPlate(image),/opaque/)
})
