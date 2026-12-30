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
    join(dir,'journal'),join(dir,'revision'),...args.map(p=>p===id||p==='--revision-journal'?p:join(dir,p))],{timeout:60000})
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
    save('revision',cropped())
    save('second',{payload:second,sha256:createHash('sha256').update(JSON.stringify(second)).digest('hex')})
    const flags=['--revision-journal','second']
    run('alignment',...flags)
    const decisions=JSON.parse(read('alignment/review.json'))
    assert.equal(decisions.conflicts.length,2)
    decisions.conflicts[1].choice='painted'
    for(const choice of ['omit','extend']){
      decisions.conflicts[0].choice=choice
      save('answers',decisions)
      run(choice,'answers','old.pr',id,...flags)
      const edition=await open(choice+'/corrected.pp')
      const restored=edition.restore(read(choice+'/corrected.pr'))
      assert.deepEqual(restored.viewport,{...request.viewport,x:67,y:43})
      const renderer=await edition.createRenderer()
      const frame=execFileSync(reader,[join(dir,choice,'corrected.pp'),'--request',join(dir,choice,'corrected.pr')])
      assert.deepEqual(Buffer.from(renderer.draw(restored)),frame)
      renderer.close()
      edition.close()
    }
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
        for(const choice of ['omit','extend']){
          await page.goto(pathToFileURL(join(dir,choice,'visibility.html')).href)
          await page.waitForSelector('#hold:visible',{timeout:5000})
          assert.equal(await page.inputValue('#start'),String(request.sample))
          assert.equal(await page.getAttribute('#seek','max'),'0')
          assert.equal(await page.textContent('#error'),'')
          const savedView=async()=>{
            const download=page.waitForEvent('download')
            await page.click('#after')
            return readFileSync(await (await download).path())
          }
          const edition=await open(choice+'/corrected.pp')
          const pinned=edition.restore(await savedView())
          assert.deepEqual({...pinned.phases},{boat:[1,3]})
          await page.uncheck('#hold')
          const free=edition.restore(await savedView())
          assert.deepEqual({...free.phases},{})
          assert.equal(free.sample,pinned.sample)
          edition.close()
        }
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
    const target=cropped()
    const {html}=await transfer(data,target,undefined,second)
    const crop=join(dir,'clipped.html')
    writeFileSync(crop,html)
    await page.goto(pathToFileURL(crop).href)
    assert.equal(await page.textContent('#brush'),'Extend mask')
    assert.equal(await page.textContent('#later'),'Omit mark')
    await page.tap('#brush')
    await page.tap('#pending')
    await page.tap('#later')
    const answers=await save()
    assert.deepEqual(answers.conflicts.map(c=>c.choice),['extend','revision'])
    assert.ok((await transfer(data,target,answers,second)).corrected)
    assert.deepEqual(errors,[])
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
})

function cropped(){
  const target=structuredClone(revision)
  const layer=original(target)
  const [x,y,w,h]=layer.rect
  const pixels=ink(target)
  layer.rect=[x+1,y,w-1,h]
  layer.coverage=pixels.filter((_,k)=>k%w!==0).toString('base64')
  target.maskOffsets=[[id,-1,0]]
  return target
}
const second={version:'brush/1',source,gestures:[[id,[0,0,1,0,2,0,3,0]],[id,[1,0]]]}
test('the revised journal distinguishes intentional returns from untouched pixels',async()=>{
  const {report}=await transfer(data,revision,undefined,second)
  assert.deepEqual(report.conflicts.map(c=>c.x),[0,1])
  report.conflicts[0].choice='painted'
  report.conflicts[1].choice='revision'
  const {corrected}=await transfer(data,revision,report,second)
  assert.deepEqual(corrected,stroke(revision,'boat-side',[0,0]))
  await assert.rejects(transfer(data,revision,report),/Stale/)
  const wrong=structuredClone(second)
  original(wrong.source).rect[1]++
  await assert.rejects(transfer(data,revision,undefined,wrong),/fork/)
  await assert.rejects(transfer(data,revision,undefined,data),/coverage/)
})
test('cropped pose requires registration and explicit handling of lost ink',async()=>{
  const target=cropped()
  const {report}=await transfer(data,target,undefined,second)
  assert.equal(report.conflicts.length,2)
  const [cut,inside]=report.conflicts
  assert.deepEqual([cut.x,cut.y,cut.clipped,cut.extendable],[-1,0,true,true])
  assert.equal(inside.x,0)
  inside.choice='painted'
  cut.choice='omit'
  const kept=await transfer(data,target,report,second)
  assert.deepEqual(original(kept.corrected),original(stroke(target,'boat-side',[0,0])))
  cut.choice='extend'
  const expanded=await transfer(data,target,report,second)
  const mask=original(expanded.corrected)
  assert.deepEqual(mask.rect,original(revision).rect)
  const expected=ink(stroke(revision,'boat-side',[0,0,1,0]))
  for(let k=mask.rect[2];k<expected.length;k+=mask.rect[2])expected[k]=0
  assert.deepEqual(ink(expanded.corrected),expected)
  const history=createHistory(target.scene)
  await history.recover(expanded.checkpoint)
  assert.deepEqual(history.undo(),target.scene)
  target.maskOffsets=[[id,999,0]]
  await assert.rejects(transfer(data,target),/registration/)
})
test('a later pose touching the world edge blocks extension even when the first pose fits',async()=>{
  const target=cropped()
  const layer=original(target)
  layer.path[layer.path.length-1]=[-layer.rect[0],0]
  const {report}=await transfer(data,target)
  assert.equal(report.conflicts[0].extendable,false)
  report.conflicts[0].choice='extend'
  await assert.rejects(transfer(data,target,report),/Invalid overlap/)
  report.conflicts[0].choice='omit'
  assert.ok((await transfer(data,target,report)).corrected)
})
