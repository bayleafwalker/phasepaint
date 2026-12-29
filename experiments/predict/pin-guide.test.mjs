import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {continueRepair} from './continue.mjs'
import {dusk} from '../living/rig/dusk.mjs'
import {bindPins,methods,readPins} from '../living/rig/pin-review.mjs'
import {frames,project} from '../living/rig/model.mjs'
import {trial} from './choice-fixtures.mjs'
import {guidePage,independentPose,recommendPin} from './pin-guide.mjs'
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
    const originalPose=String(guide.pose)
    for(const mode of ['joint','turn']){
      await page.click('#'+mode+'Order')
      assert.equal(await page.inputValue('#pose'),String(guide.priority[mode][0]))
      assert.deepEqual(await page.locator('#pose option').evaluateAll(nodes=>nodes.map(n=>Number(n.value))),guide.priority[mode])
      assert.ok(await page.locator('#moves tr').count())
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
    }
    await page.click('#independent')
    const widest=[...guide.rows].sort((a,b)=>b.spread-a.spread||a.pose-b.pose)[0]
    assert.equal(await page.inputValue('#pose'),String(widest.pose))
    await page.click('#visible')
    assert.equal(await page.inputValue('#pose'),originalPose)
    await page.selectOption('#pose',{index:1})
    assert.ok(await page.isDisabled('#save'))
    await page.fill('#x','55')
    await page.selectOption('#pose',originalPose)
    assert.equal(await page.inputValue('#x'),'12')
    assert.equal(await page.inputValue('#y'),'11')
    const download=page.waitForEvent('download')
    await page.click('#save')
    const file=await (await download).path()
    const saved=JSON.parse(readFileSync(file))
    const expected=json('points')
    for(const i of [1,2,3,4])expected[i]=guide.pose===i+1?[12,11]:null
    assert.deepEqual(saved,expected)
    const next=join(dir,'after-pin')
    const again=JSON.parse(invoke(process.execPath,[repair,'--continue',out,file,next],{input:'',timeout:120000}))
    assert.equal(again.filled.length,3)
    assert.ok(!again.filled.includes(guide.pose-1))
    assert.deepEqual(JSON.parse(readFileSync(join(next,'points.json')))[guide.pose-1],[12,11])
    assert.deepEqual(again.added,[guide.pose])
    let previous=next
    const authored=dusk().scene.layers.find(l=>l.id==='willow')
    const track=saved.slice(),added=[guide.pose]
    for(let i=2;i<=4;i++){
      await page.goto(pathToFileURL(join(previous,'pin-guide.html')).href)
      assert.equal(await page.locator('#pose option').count(),5-i)
      assert.ok((await page.textContent('#progress')).includes(added.join(' → ')))
      const pose=Number(await page.inputValue('#pose'))
      assert.equal(track[pose-1],null)
      const [x,y]=frames(authored,pose-1).get('bough').pin
      await page.fill('#x',String(x))
      await page.fill('#y',String(y))
      const download=page.waitForEvent('download')
      await page.click('#save')
      const nextFile=await (await download).path()
      added.push(pose)
      track[pose-1]=[x,y]
      assert.deepEqual(JSON.parse(readFileSync(nextFile)),track)
      const folder=join(dir,'after-'+i)
      const info=JSON.parse(invoke(process.execPath,[repair,'--continue',previous,nextFile,folder],{input:'',timeout:120000}))
      assert.deepEqual(info.added,added)
      assert.equal(info.filled.length,4-i)
      assert.equal(info.previousReview,JSON.parse(readFileSync(join(previous,'review.json'))).checksum)
      previous=folder
    }
    assert.deepEqual(JSON.parse(readFileSync(join(previous,'points.json'))),track)
    assert.deepEqual(JSON.parse(readFileSync(join(previous,'completed.json'))).added,added)
    const covered=dusk(),r=report(covered)
    covered.scene.layers.push({id:'veil',kind:'plate',rect:[0,0,128,80],color:'#053432'})
    const obs=Array.from({length:12},(_,i)=>i<2?null:pin(covered,i))
    const path=join(dir,'covered.html')
    const hidden=recommendPin(project(covered),r,{preview:true})
    writeFileSync(path,guidePage(covered,r,obs,hidden))
    await page.goto(pathToFileURL(path).href)
    assert.ok(await page.isDisabled('#visible'))
    assert.ok(await page.isHidden('#compare'))
    const coveredImage=await pixels()
    await page.check('#solo')
    assert.ok(await page.isVisible('#compare'))
    await page.click('#a')
    const isolated=await pixels()
    await page.click('#b')
    assert.notEqual(await pixels(),isolated)
    await page.uncheck('#solo')
    assert.equal(await pixels(),coveredImage)
    assert.deepEqual(errors,[])
  })


test('continuation accepts one measurement only and rejects damaged bindings',async()=>{
  const doc=dusk(),details=report(doc)
  details.filled=[0,1]
  const bound=await bindPins(doc,doc,'willow','lamp',details)
  const points=Array.from({length:12},(_,i)=>i<2?null:pin(doc,i))
  await assert.rejects(continueRepair(doc,bound,points),/No observation/)
  points[0]=[51,11]
  assert.deepEqual(await continueRepair(doc,bound,points),{added:[1],previousReview:bound.checksum})
  await assert.rejects(continueRepair(doc,bound,points.slice(1)),/count/)
  await assert.rejects(continueRepair(doc,{...bound,method:'hermite'},points),/Damaged/)
  const changed=structuredClone(doc)
  changed.scene.layers[0].color='#ff0088'
  await assert.rejects(continueRepair(changed,bound,points),/matching/)
  points[1]=[51,12]
  await assert.rejects(continueRepair(doc,bound,points),/one observation/)
  points[1]=null
  points[4]=[100,70]
  await assert.rejects(continueRepair(doc,bound,points),/Previously observed/)
  points[4]=null
  await assert.rejects(continueRepair(doc,bound,points),/Missing or invalid/)
})

test('independent pin priority falls back to the middle of a wrap when methods agree',()=>{
  const observed=[null,null,[0,0],null,[0,0],null]
  assert.equal(independentPose(observed,[{pose:4,spread:0}]).pose,1)
  assert.equal(independentPose(observed,[{pose:4,spread:2}]).pose,4)
})

test('ranking is invariant to parent quarter turns and to masked placeholders at a wrap',async()=>{
  const observed=Array.from({length:8},(_,i)=>[7,0,1].includes(i)?null:[0,0])
  const candidates=Object.fromEntries(methods.map(m=>[m,observed.map((p,i)=>p??[m==='harmonic'&&i===0?2:0,0])]))
  let first
  for(const root of [true,false]){
    const {doc,report:r}=await trial({id:9,observed,root},{recommended:'hold',candidates},false)
    const ranking=recommendPin(doc,r).priority
    assert.equal(ranking.joint[0],1)
    assert.equal(ranking.turn[0],1)
    const middle=ranking.scores.find(s=>s.pose===1)
    assert.ok(middle.reversal>0)
    assert.deepEqual(middle.alternatives.find(a=>a.name==='harmonic').turn,[1,0])
    if(first){
      assert.deepEqual(first.joint,ranking.joint)
      assert.deepEqual(first.turn,ranking.turn)
      assert.deepEqual(first.scores.map(s=>s.reversal),ranking.scores.map(s=>s.reversal))
    }
    first=ranking
    for(const i of [7,0,1])doc.scene.layers[1].joints.at(-1).path[i][0]=-3
    assert.deepEqual(recommendPin(doc,r).priority,ranking)
  }
})
