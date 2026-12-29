import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {dusk} from '../living/rig/dusk.mjs'
import {methods,readPins} from '../living/rig/pin-review.mjs'
import {frames,project} from '../living/rig/model.mjs'
import {recommendPin} from './pin-guide.mjs'
import {invoke} from './local-predict.mjs'

const pin=(doc,i)=>frames(doc.scene.layers.find(l=>l.id==='willow'),i).get('lamp').pin
function report(doc){
  const inspect=[0,1].map((i)=>{
    const [x,y]=pin(doc,i)
    return {pose:i+1,spread:3-i,proposals:Object.fromEntries(methods.map(m=>[m,[m==='hold'?x:x+3-i,y]]))}
  })
  return {method:'hold',layer:'willow',joint:'lamp',inspect,filled:[0,1]}
}

test('linked water can expose a hidden joint, and opaque layers can hide both',()=>{
  const doc=dusk(),review=report(doc),original=structuredClone(doc)
  const first=recommendPin(doc,review)
  assert.ok(first.pose)
  assert.deepEqual(doc,original)
  const veil={id:'veil',kind:'plate',rect:[0,0,128,40],color:'#040506'}
  doc.scene.layers.push(veil)
  const echo=recommendPin(project(doc),review)
  assert.ok(echo.pose)
  assert.ok(echo.rows[0].score<first.rows[0].score)
  veil.rect[3]=80
  const hidden=recommendPin(project(doc),review,{preview:true})
  assert.equal(hidden.pose,null)
  assert.equal(hidden.preview,undefined)
  assert.ok(hidden.rows.every(r=>r.score===0&&r.spread>0))
})

test('covered large spread yields to visible smaller disagreement, and independent phases are sampled',()=>{
  const doc=dusk(),review=report(doc)
  doc.scene.layers.push({id:'veil',kind:'pose',rect:[30,0,48,80],color:'#123455',clock:'wind',
    path:Array.from({length:12},(_,i)=>[i?48:0,0])})
  const guide=recommendPin(project(doc),review,{preview:true})
  assert.equal(guide.pose,2)
  assert.equal(guide.rows[1].score,0)
  assert.equal(guide.preview.length,2)
  doc.scene.clocks.push({id:'veil'})
  doc.scene.layers.at(-1).clock='veil'
  const extra=recommendPin(project(doc),review)
  assert.equal(extra.samples,4)
  assert.ok(extra.rows.every(row=>row.score>0))
  assert.equal(extra.rows.find(r=>r.pose===2).score,guide.rows[0].score*.75)
})

test('invalid choices do not create visible demand and over-budget review abstains',()=>{
  const doc=dusk(),review=report(doc)
  for(const entry of review.inspect){
    for(const m of methods)entry.proposals[m]=m==='hold'?entry.proposals.hold:[-600,0]
  }
  const bad=recommendPin(doc,review)
  assert.equal(bad.pose,null)
  assert.ok(bad.rows.every(row=>row.rejected.length===1))
  doc.scene.width=doc.scene.height=2048
  assert.equal(recommendPin(project(doc),review).reason,'render budget')
})

test('local guide exports exactly one canvas pin and keeps unobserved values null',
  {skip:!process.env.CHROME||!process.env.PY},async t=>{
    const dir=mkdtempSync(join(tmpdir(),'pin-guide-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const repair=fileURLToPath(new URL('./repair.mjs',import.meta.url))
    const out=join(dir,'revision')
    const result=JSON.parse(invoke(process.execPath,[repair,'--dusk','willow','bough','--arc',out],{input:'',timeout:120000}))
    const json=name=>JSON.parse(readFileSync(join(out,name+'.json')))
    const guide=json('pin-guide')
    assert.ok(guide.pose)
    assert.equal(result.nextPin.pose,guide.pose)
    assert.equal(guide.review,json('review').checksum)
    await readPins(json('repaired.rig'),json('review'))
    const {chromium}=await import('playwright')
    const browser=await chromium.launch({executablePath:process.env.CHROME})
    t.after(()=>browser.close())
    const page=await browser.newPage({viewport:{width:390,height:844},offline:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(pathToFileURL(join(out,'pin-guide.html')).href)
    page.setDefaultTimeout(5000)
    assert.equal(await page.textContent('#title'),'Check pose '+guide.pose)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
    assert.ok(await page.isDisabled('#save'))
    await page.click('#a')
    const pixels=()=>page.locator('canvas').evaluate(canvas=>canvas.toDataURL())
    const first=await pixels()
    await page.click('#b')
    assert.notEqual(await pixels(),first)
    const box=await page.locator('canvas').boundingBox()
    await page.mouse.click(box.x+box.width*12.5/128,box.y+box.height*11.5/80)
    assert.equal(await page.inputValue('#x'),'12')
    assert.equal(await page.inputValue('#y'),'11')
    await page.fill('#x','128')
    assert.ok(await page.isDisabled('#save'))
    await page.fill('#x','12')
    const download=page.waitForEvent('download')
    await page.click('#save')
    const file=await (await download).path()
    const saved=JSON.parse(readFileSync(file))
    const expected=json('points')
    for(const i of [1,2,3,4])expected[i]=guide.pose===i+1?[12,11]:null
    assert.deepEqual(saved,expected)
    const next=join(dir,'after-pin')
    const again=JSON.parse(invoke(process.execPath,[repair,join(out,'repaired.rig.json'),'willow','bough',file,next],{input:'',timeout:120000}))
    assert.equal(again.filled.length,3)
    assert.ok(!again.filled.includes(guide.pose-1))
    assert.deepEqual(JSON.parse(readFileSync(join(next,'points.json')))[guide.pose-1],[12,11])
    assert.deepEqual(errors,[])
  })
