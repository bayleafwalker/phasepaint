import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {prepare,renderValidated as draw} from '../../experiments/living/render.mjs'
import {checkWork,example,review,render,verifyRegions} from './painting.mjs'
import {nightTrain} from './night-train.mjs'
import {edit,living} from './composition.mjs'
import {gridPlan,gridRenderer} from './grid-renderer.mjs'

const pin=(x,y)=>({id:'pin',kind:'mask',rect:[x,y,1,1],color:'#00ff00',coverage:'/w=='})
const product=(a,b,n,m)=>Array.from({length:n*m},(_,i)=>({[a]:[Math.floor(i/m),n],[b]:[i%m,m]}))

test('Aava admits four masked alternatives under the same limit and keeps all 48 original frames',()=>{
  const doc=nightTrain(), scene=living(doc)
  const cells=product('train','weather',12,4)
  const plan=gridPlan(scene,cells.length)
  assert.equal(plan.work,11_520_000)
  const reader=gridRenderer(prepare(scene),plan,cells.length)
  for (const p of cells) assert.deepEqual(reader.composite(p),draw(scene,p))
  const candidates=[1,2,3,4].map(x=>living(edit(doc,[{op:'addLayer',layer:pin(x,0)}],
    ['station',[0,0,1,90]],{mode:'structure'})))
  const next=candidates[0]
  assert.throws(()=>checkWork([scene,next],48),/Layer pixel work/)
  assert.throws(()=>verifyRegions(scene,next,[[1,0,1,1]]),/Protected pixels/)
  const report=review(scene,{candidates})
  assert.equal(report.frames,48)
  assert.equal(report.groups.length,5)
  assert.deepEqual(report.comparisons.map(c=>c.changedFrames),[48,48,48,48])
  assert.deepEqual(report.comparisons.map(c=>c.bounds),[1,2,3,4].map(x=>[x,0,1,1]))
  assert.throws(()=>review(scene,{candidates:[...candidates,next]}),/Layer pixel work/)
})

function mixed() {
  const scene=example()
  scene.layers.splice(1,0,pin(0,0))
  scene.layers.push(
    {id:'post-accent',kind:'plate',rect:[8,4,1,1],color:'#392d43'},
    {id:'ripples',kind:'ripple',rect:[0,7,12,4],seed:123,poses:4,clock:'watch',color:'#10708b'},
    {id:'sprite',kind:'pose',rect:[3,3,2,1],clock:'watch',color:'#ccbbaa',coverage:'AP8=',path:[[-3,-3],[4,2]]},
    {id:'arm',kind:'articulated',clock:'watch',color:'#abcdef',rect:[1,2,6,6],
      joints:[{id:'root',parent:null,pivot:[2,2],path:[[0,0,0],[1,0,1]]}],
      parts:[{id:'shirt',joint:'root',rect:[1,2,2,1],coverage:'AP8='}]})
  return prepare(scene)
}

test('binary planes preserve interleaved layers, exact turns, independent buffers and layer identities',()=>{
  const scene=mixed()
  const cells=product('tide','watch',8,4)
  cells.push({tide:[4294967296,8589934593],watch:[-2n,7n]})
  const plan=gridPlan(scene,cells.length)
  const reader=gridRenderer(scene,plan,cells.length)
  const held=reader.composite(cells[0])
  for (const p of cells) {
    assert.deepEqual(reader.composite(p),draw(scene,p))
    const ids=new Uint8Array(scene.width*scene.height)
    for (const [j,l] of scene.layers.entries()) {
      const solo=draw(scene,p,l.id)
      for (let i=0;i<ids.length;i++) if (solo[i*4+3]) ids[i]=j+1
    }
    assert.deepEqual(reader.owners(p),ids)
  }
  assert.deepEqual(held,draw(scene,cells[0]))
  scene.layers[0].color='#ffffff'
  const fresh=gridRenderer(scene,plan,cells.length)
  assert.deepEqual(fresh.composite(cells[0]),draw(scene,cells[0]))
  const {coverage}=review(scene,{target:'lamp'})
  assert.equal(coverage.visiblePixels+coverage.hiddenPixels,32*4)
  assert.equal(coverage.occluders['post-accent'],8)
  assert.equal(coverage.occluders.sprite,4)
})

test('locks, heatmap and diff agree with reference RGBA at every joint phase including target solo',async()=>{
  const scene=mixed(), prior=mixed()
  prior.layers.find(l=>l.id==='lamp').clock='watch'
  const cells=product('tide','watch',8,8)
  verifyRegions(scene,prior,[[8,4,1,1]])
  assert.throws(()=>verifyRegions(scene,prior,[[2,4,1,1]]),/Protected pixels/)
  for (const target of [null,'lamp']) for (const before of [null,prior]) {
    const observed=before ? cells : product('tide','watch',8,4)
    const counts=new Uint16Array(scene.width*scene.height)
    for (const phases of observed) {
      const a=new Uint32Array(draw(before??scene,before?phases:observed[0],target).buffer)
      const b=new Uint32Array(draw(scene,phases,target).buffer)
      for (let i=0;i<a.length;i++) if (a[i]!==b[i]) counts[i]++
    }
    const expected=Buffer.alloc(counts.length*4)
    counts.forEach((v,i)=>{
      const t=v/observed.length
      expected.set(v?[130+125*t,55+160*t,60,255]:[13,29,44,255],i*4)
    })
    const image=await render(scene,{mode:before?'diff':'heatmap',before,target})
    assert.deepEqual(await sharp(Buffer.from(image.data,'base64')).raw().toBuffer(),expected)
  }
})

test('reject oversized cached masks, repeated dynamic layers and overlapping articulated work',()=>{
  const scene=example()
  scene.width=scene.height=2048
  scene.layers=Array.from({length:4},(_,i)=>({...scene.layers[0],id:'plate-'+i}))
  scene.events=[{id:'tick',clock:'watch',start:[0,1],end:[1,2]}]
  assert.throws(()=>review(scene),/coverage-mask budget/)
  const moving=mixed()
  moving.width=moving.height=1024
  assert.throws(()=>review(moving),/Layer pixel work/)
  const heavy=mixed()
  heavy.width=heavy.height=256
  const arm=heavy.layers.at(-1), coverage=Buffer.alloc(256*256,255).toString('base64')
  arm.rect=[0,0,256,256]
  arm.joints[0].path=[[0,0,0]]
  arm.parts=Array.from({length:32},(_,i)=>({id:'part-'+i,joint:'root',rect:[0,0,256,256],coverage}))
  assert.throws(()=>review(heavy),/Layer pixel work/)
})
