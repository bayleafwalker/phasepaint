import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {example,edit,review} from './painting.mjs'
import {evidence} from './evidence.mjs'

const compare=(a,b,options) => evidence(a,b,review(a,{candidates:[b]}),options)

function masked(width,height,include) {
  const coverage=Buffer.alloc(width*height)
  for (let i=0;i<coverage.length;i++) if (include(i%width,Math.floor(i/width))) coverage[i]=255
  const scene={id:'marks',version:2,width,height,clocks:[],events:[],layers:[
    {id:'paper',kind:'plate',rect:[0,0,width,height],color:'#163c60'},
    {id:'ink',kind:'mask',rect:[0,0,width,height],color:'#ff8800',coverage:coverage.toString('base64')}
  ]}
  return [scene,edit(scene,[{op:'set',id:'ink',field:'color',value:'#ffaabb'}])]
}

test('the overview and detail show the exact same independent-clock witness',async()=>{
  const before=example()
  const after=edit(before,[{op:'set',id:'lamp',field:'clock',value:'watch'}])
  const {image,panels,phases,regions,changedPixels,suggestions}=await compare(before,after)
  assert.deepEqual(phases,{tide:[0,1],watch:[2,8]})
  assert.equal(changedPixels,8)
  assert.equal(image.mimeType,'image/png')
  assert.equal(panels.length,6)
  assert.deepEqual(regions[0].bounds,[2,4,4,2])
  assert.deepEqual(suggestions[0],{tool:'inspect',phases,pixel:regions[0].pixel})
  const {data,info}=await sharp(Buffer.from(image.data,'base64')).raw().toBuffer({resolveWithObject:true})
  assert.equal(info.width,image.width)
  assert.equal(info.height,image.height)
  for (const {view,crop:[left,top,w,h],rect:[x,y,dw,dh]} of panels) {
    const sx=x+(2-left)*dw/w, sy=y+(4-top)*dh/h
    const i=info.channels*(sx+sy*info.width)
    assert.equal(data.toString('hex',i,i+3),{before:'ffd089',after:'163c60',diff:'ffd73c'}[view])
  }
})

test('rank disconnected changes by area and never join across a row boundary',async()=>{
  const scenes=masked(64,32,(x,y) => (x>=61&&y===0) || (x<=3&&y===1) ||
    (x>=20&&x<25&&y===21) || (x===32&&y===31))
  const result=await compare(...scenes)
  assert.equal(result.changedPixels,13)
  assert.deepEqual(result.regions.map(r=>r.bounds),[[20,21,5,1],[0,1,4,1],[61,0,3,1]])
  assert.equal(result.panels.length,12)
  assert.ok(result.image.width*result.image.height<400000)
  for (const {crop:[x,y,w,h],rect:[,,dw,dh]} of result.panels.slice(3)) {
    assert.ok(x>=0 && y>=0 && x+w<=64 && y+h<=32)
    assert.ok(dw>=w && dh>=h)
  }
  assert.equal((await compare(...scenes,{maxCrops:1})).regions.length,1)
  assert.equal((await compare(...scenes,{maxCrops:0})).panels.length,3)
})

test('many tiny islands and a large hollow outline yield bounded, real inspection pixels',async()=>{
  const scattered=await compare(...masked(512,512,(x,y)=>(x+y)%2===0))
  assert.equal(scattered.changedPixels,131072)
  assert.equal(scattered.regions.length,3)
  assert.equal(new Set(scattered.regions.map(r=>r.crop.join())).size,3)
  const border=(x,y)=>x===0 || y===0 || x===511 || y===511
  const hollow=await compare(...masked(512,512,border))
  const [{pixel:[x,y],crop:[left,top,w,h]}]=hollow.regions
  assert.ok(border(x,y))
  assert.ok(left<=x && x<left+w && top<=y && y<top+h)
  assert.ok(w<=160 && h<=96)
})

test('hidden paint has no fabricated composite changes and can be inspected solo',async()=>{
  const before=example()
  before.layers[1].rect=[8,4,1,1]
  before.layers[1].path=[[0,0]]
  const after=edit(before,[{op:'set',id:'lamp',field:'color',value:'#ff0000'}])
  const result=await compare(before,after)
  assert.equal(result.changedPixels,0)
  assert.equal(result.regions.length,0)
  assert.equal(result.panels.length,3)
  assert.equal(result.suggestions[0].mode,'ownership')
  const report=review(before,{target:'lamp',candidates:[after]})
  const solo=await evidence(before,after,report)
  assert.equal(solo.changedPixels,1)
  assert.deepEqual(solo.regions[0].pixel,[8,4])
  await assert.rejects(evidence(before,before,report),/disagrees/)
})

test('reject invalid budgets and oversized work before allocating a sheet',async()=>{
  const before=example()
  const report=review(before,{candidates:[before]})
  for (const maxCrops of [-1,0.5,4,Infinity]) {
    await assert.rejects(evidence(before,before,report,{maxCrops}),/maxCrops/)
  }
  const huge={...before,width:4096,height:4096}
  await assert.rejects(evidence(huge,huge,report),/pixels/)
  const heavy={...before,width:2048,height:2048,layers:Array.from({length:8},(_,i)=>({
    ...before.layers[0],id:'plate-'+i
  }))}
  await assert.rejects(evidence(heavy,heavy,report),/Layer pixel work/)
})

test('a single changed corner survives the overview even with the crop budget at zero',async()=>{
  const result=await compare(...masked(512,512,(x,y)=>x===0&&y===0),{maxCrops:0})
  const [x,y]=result.panels[2].rect
  const pixels=await sharp(Buffer.from(result.image.data,'base64')).extract({left:x,top:y,width:1,height:1}).raw().toBuffer()
  assert.equal(pixels.toString('hex',0,3),'ffd73c')
})
