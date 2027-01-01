import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {render} from '../../experiments/living/render.mjs'
import {edit,example,review} from './painting.mjs'
import {comparisonSheet} from './comparison-sheet.mjs'

const faulty=example()
const fixed=edit(faulty,[{op:'set',id:'lamp',field:'clock',value:'watch'}])
const variants=Array.from({length:16},(_,i)=>edit(i<8 ? faulty : fixed,[
  {op:'set',id:'lamp',field:'path',value:Array.from({length:8},(_,j)=>[(i+j)%8,0])}
]))
const report=review(variants[0],{candidates:variants.slice(1),target:'lamp',budget:2})

async function pixels(image) {
  assert.equal(image.mimeType,'image/png')
  const {data,info}=await sharp(Buffer.from(image.data,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  assert.equal(info.width,image.width)
  assert.equal(info.height,image.height)
  return (x,y)=>data.readUInt32BE((y*info.width+x)*4)
}

test('two labeled observations preserve all sixteen lamp signatures at a common scale',async()=>{
  const {image,panels}=await comparisonSheet(variants,report)
  const pixel=await pixels(image)
  assert.equal(panels.length,32)
  assert.ok(panels.every(({candidate,row},i)=>row*16+candidate===i))
  assert.ok(image.width*image.height<500_000)
  const signatures=variants.map(()=>[])
  for (const {candidate,row,phases,crop,rect:[x,y,dw,dh]} of panels) {
    assert.deepEqual(phases,report.observations[row].phases)
    assert.deepEqual(crop,[1,3,11,4])
    const [left,top,w,h]=crop
    const scale=dw/w
    assert.ok(Number.isInteger(scale) && scale>=1 && dh===h*scale)
    const raw=Buffer.from(render(variants[candidate],phases,'lamp').buffer)
    const signature=[]
    for (let j=0;j<h;j++) for (let i=0;i<w;i++) {
      const expected=raw.readUInt32BE(((top+j)*faulty.width+left+i)*4)
      const actual=pixel(x+i*scale,y+j*scale)
      if (expected) assert.equal(actual,expected)
      else assert.notEqual(actual,0xffd089ff)
      signature.push(actual)
    }
    signatures[candidate][row]=signature.join(',')
  }
  // Also checks that the matte stays aligned across panels. Differing
  // checkerboard origins would create false distinctions on the first row.
  assert.equal(new Set(signatures.map(s=>s[0])).size,8)
  assert.equal(new Set(signatures.map(s=>s.join('/'))).size,16)
})

test('composite keeps context and solo handles a layer missing on either side',async()=>{
  const {panels,image}=await comparisonSheet([faulty,fixed],review(faulty,{candidates:[fixed]}))
  const pixel=await pixels(image)
  for (const {candidate,rect:[x,y,dw,dh],crop:[left,top,w,h]} of panels) {
    assert.equal(pixel(x+(2-left)*dw/w,y+(4-top)*dh/h),candidate ? 0x163c60ff : 0xffd089ff)
  }
  const removed={...faulty,layers:faulty.layers.filter(l=>l.id!=='lamp')}
  for (const scenes of [[removed,faulty],[faulty,removed]]) {
    const result=await comparisonSheet(scenes,review(scenes[0],{candidates:[scenes[1]],target:'lamp'}))
    const sample=await pixels(result.image)
    for (const {candidate,rect:[x,y,dw,dh],crop:[left,top,w,h]} of result.panels) {
      const p=sample(x+(2-left)*dw/w,y+(4-top)*dh/h)
      assert.equal(p===0xffd089ff,scenes[candidate]===faulty)
    }
  }
})

test('maximum grid, long slugs, clipped edges and many clocks keep bounded pixels and complete metadata',async()=>{
  const id='a'.repeat(48)
  const scene={id,version:2,width:6,height:8,events:[],clocks:Array.from({length:64},(_,i)=>({id:'c'+i})),
    layers:[{id,kind:'plate',rect:[0,0,6,8],color:'#163c60'}]}
  const scenes=Array.from({length:16},(_,i)=>({...scene,layers:[{...scene.layers[0],color:'#12223'+i.toString(16)}]}))
  const result=review(scenes[0],{target:id,candidates:scenes.slice(1)})
  const rows=Array.from({length:16},(_,i)=>({...result.observations[0],phases:{
    ...result.observations[0].phases,c63:[i,16]
  }}))
  const {image,panels}=await comparisonSheet(scenes,{...result,observations:rows})
  assert.ok(image.width*image.height<=3_000_000)
  assert.equal(new Set(panels.map(p=>p.candidate+'/'+p.row)).size,256)
  for (const {row,phases,crop,rect:[x,y,w,h]} of panels) {
    assert.deepEqual(phases,rows[row].phases)
    assert.deepEqual(crop,[0,0,6,8])
    assert.ok(x>=0 && y>=0 && x+w<=image.width && y+h<=image.height)
  }
})

test('reject malformed or excessive sheets before rendering',async()=>{
  const reject=(scenes,patch,why)=>assert.rejects(comparisonSheet(scenes,{...report,...patch}),why)
  for (const scenes of [[faulty],Array(17).fill(faulty)]) await reject(scenes,{},/alternatives/)
  for (const observations of [[],Array(17).fill(report.observations[0])])
    await reject(variants,{observations},/observations/)
  await reject(variants,{target:'<image>'},/target/)
  const forged=structuredClone(faulty)
  forged.clocks[0].id='</text><image/>'
  await reject([forged,fixed],{},/slug/)
  await reject(variants,{observations:[{...report.observations[0],groups:{length:'</text>'}}]},/groups/)
  await reject(variants,{comparisons:[]},/comparison/)
  await reject(variants,{comparisons:[{candidate:1,bounds:[16,1,1,1]},...report.comparisons.slice(1)]},/bounds/)
  for (const phases of [{}, {tide:[0,0],watch:[1,8]}, {tide:['<g>',1],watch:[1,8]}])
    await reject(variants,{observations:[{...report.observations[0],phases}]},/phase/)
  await reject([faulty,{...fixed,width:17}],{},/matching/)
  const heavy={...faulty,width:2048,height:2048}
  await reject(Array(16).fill(heavy),{},/work/)
})
