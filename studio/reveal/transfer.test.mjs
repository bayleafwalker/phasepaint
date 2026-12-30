import {pathToFileURL} from 'node:url'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {glasswater,drivers} from '../../experiments/living/crossing/glasswater.mjs'
import {createHistory} from '../../experiments/living/edit.mjs'
import {openEdition} from '../../sdk/request.mjs'
import {stroke} from './mark.mjs'
import {transfer} from './transfer.mjs'

const source=JSON.parse(JSON.stringify({scene:glasswater(),drivers}))
const id='punt-7'
const original=s=>s.scene.layers.find(l=>l.id===id||l.id==='boat-side')
const ink=s=>Buffer.from(original(s).coverage,'base64')
const data={version:'brush/1',source,gestures:[[id,[0,0,1,0,2,0]],[id,[0,0]]]}
const revision=structuredClone(stroke(source,id,[0,0,2,0,3,0]))
original(revision).rect[1]+=5
original(revision).path=original(revision).path.map(([x,y])=>[x+2,y])
original(revision).id='boat-side'
revision.layerLinks=[[id,'boat-side']]
revision.drivers.reverse()
revision.scene.clocks.reverse()
test('transfer respects independent, shared and deliberately restored cells',async()=>{
  const {report,corrected}=await transfer(data,revision)
  assert.equal(corrected,undefined)
  assert.deepEqual(report.masks,[{from:id,to:'boat-side',dx:0,dy:5,applied:1,independent:1,agreed:1,restored:0}])
  assert.equal(report.conflicts.length,1)
  const cell=report.conflicts[0]
  assert.deepEqual([cell.layer,cell.x,cell.y,cell.choice],['boat-side',0,0,null])
  for(const choice of ['revision','painted']){
    cell.choice=choice
    const result=await transfer(data,revision,report)
    const expected=stroke(revision,'boat-side',choice==='revision'?[1,0]:[0,0,1,0])
    assert.deepEqual(result.corrected,expected)
    const restored=createHistory(revision.scene)
    await restored.recover(result.checkpoint)
    assert.deepEqual(restored.scene,expected.scene)
    assert.deepEqual(restored.undo(),revision.scene)
  }
  assert.notDeepEqual(ink(source),ink(revision))
})
test('overlap decisions cannot cross masks, archives or changed revisions',async()=>{
  const {report}=await transfer(data,revision)
  await assert.rejects(transfer(data,stroke(revision,'boat-side',[4,0]),report),/Stale/)
  await assert.rejects(transfer(data,{...revision,layerLinks:[]}),/matching mask/)
  report.conflicts[0].x++
  await assert.rejects(transfer(data,revision,report),/Invalid overlap/)
  report.conflicts=[]
  await assert.rejects(transfer(data,revision,report),/Invalid overlap/)
  const size=structuredClone(revision)
  const mask=original(size)
  mask.rect[2]++
  mask.coverage=Buffer.alloc(mask.rect[2]*mask.rect[3],255).toString('base64')
  await assert.rejects(transfer(data,size),/matching mask/)
})
test('offline transfer builds a matching native view at the last sample',{skip:!process.env.PLAYER},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'transfer-'))
  const run=(out,...args)=>execFileSync(process.execPath,['studio/reveal/transfer.mjs',join(dir,out),
    join(dir,'journal'),join(dir,'revision'),...args.map(p=>p===id?p:join(dir,p))],{timeout:60000})
  const save=(path,value)=>writeFileSync(join(dir,path),JSON.stringify(value))
  const read=path=>readFileSync(join(dir,path))
  try{
    save('journal',{payload:data,sha256:createHash('sha256').update(JSON.stringify(data)).digest('hex')})
    save('revision',revision)
    run('review')
    assert.throws(()=>read('review/corrected.pp'),/ENOENT/)
    const report=JSON.parse(read('review/review.json'))
    report.conflicts[0].choice='painted'
    save('answers',report)
    run('first','answers')
    const open=path=>openEdition(read(path),{life:readFileSync('experiments/living/lifeblood/life.wasm')})
    const first=await open('first/painted.pp')
    const request={sample:(1n<<64n)-1n,viewport:{x:65,y:38,width:30,height:22},outputWidth:60,outputHeight:44,
      phases:{boat:[1,3]}}
    const saved=first.save(request)
    first.close()
    writeFileSync(join(dir,'old.pr'),saved)
    run('final','answers','old.pr',id)
    const scene=await open('final/corrected.pp')
    assert.throws(()=>scene.restore(saved),/incompatible/)
    const record=read('final/corrected.pr')
    const restored=scene.restore(record)
    assert.deepEqual({...restored,phases:{...restored.phases}},{...request,viewport:{...request.viewport,x:67,y:43}})
    const reader=process.env.PP_READER??'sdk/native/out/mole'
    const pixels=execFileSync(reader,[join(dir,'final/corrected.pp'),'--request',join(dir,'final/corrected.pr')])
    const view=await scene.createRenderer()
    assert.deepEqual(Buffer.from(view.draw(restored)),pixels)
    const frame=JSON.parse(read('final/review.json')).frame
    assert.equal(frame.rgbaSHA256,createHash('sha256').update(pixels).digest('hex'))
    assert.deepEqual(frame.events,view.events(restored))
    view.close()
    scene.close()
    if(process.env.CHROME){
      const {chromium}=await import('playwright')
      const browser=await chromium.launch({executablePath:process.env.CHROME})
      try{
        const page=await browser.newPage({offline:true})
        await page.goto(pathToFileURL(join(dir,'final/corrected.html')).href)
        await page.waitForSelector('#controls:enabled',{timeout:5000})
        assert.equal(await page.inputValue('#sample'),String(request.sample))
        const visible=await page.evaluate(()=>{
          const canvas=document.querySelector('canvas')
          return [...canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data]
        })
        assert.deepEqual(Buffer.from(visible),pixels)
      }finally{await browser.close()}
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('offline overlap choices survive partial review and honour the chosen mask',{skip:!process.env.CHROME},async()=>{
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  const dir=mkdtempSync(join(tmpdir(),'mask-review-'))
  try{
    const page=await browser.newPage({offline:true,viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    const multiple={...data,gestures:[...data.gestures,[id,[3,0]],[id,[3,0]]]}
    async function open(decisions){
      const {html}=await transfer(multiple,revision,decisions)
      const path=join(dir,decisions?'second.html':'first.html')
      writeFileSync(path,html)
      await page.goto(pathToFileURL(path).href)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    async function save(){
      const download=page.waitForEvent('download')
      await page.click('#save')
      return JSON.parse(readFileSync(await (await download).path()))
    }
    await open()
    assert.match(await page.textContent('#progress'),/2 unresolved/)
    await page.tap('#brush')
    await page.click('#clear')
    assert.match(await page.textContent('#progress'),/2 unresolved/)
    await page.click('#brush')
    await open(await save())
    assert.equal(await page.getAttribute('#brush','aria-pressed'),'true')
    await page.click('#pending')
    assert.match(await page.textContent('#location'),/local .3, 0/)
    await page.click('#later')
    assert.ok(await page.isDisabled('#pending'))
    const merged=await transfer(multiple,revision,await save())
    assert.deepEqual(merged.corrected,stroke(revision,'boat-side',[0,0,1,0]))
    assert.deepEqual(errors,[])
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
})
