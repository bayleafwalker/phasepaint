// Compile once. Exercise a prepared custom element after disconnection and
// a fresh standalone file with no origin, then replay its saved positions.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {openEdition} from './request.mjs'
import {painting} from './panorama/painting.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-atlas-')),path=name=>join(root,name)
const request=(x,y,width,height)=>({viewport:{x,y,width,height},outputWidth:128,outputHeight:70})
const water=request(23920,18360,10240,5600),town=request(44400,8880,20640,8640)
const inset=request(24120,18600,3100,1600),gap=request(0,0,3200,1200)
const views=[{key:'town',request:town},{key:'water',request:water},{key:'inset',request:inset}]
const scene=await openEdition(painting()),oracle=await scene.createRenderer()
const errors=[],traffic=[]
let browser
try{
  await build(root)
  writeFileSync(path('views.json'),JSON.stringify(views))
  execFileSync(process.execPath,['sdk/offline.mjs','--regions',path('fjord.pi'),path('views.json'),path('book.html'),path('data')])
  const html=readFileSync(path('book.html'),'utf8')
  const stored=[...html.matchAll(/id="media[0-9]+">([^<]+)</g)].map(m=>Buffer.from(m[1],'base64').length)
  assert.equal(stored.length,views.length)
  const {id}=JSON.parse(readFileSync(path('data/collection.json')))
  writeFileSync(path('index.html'),'<!doctype html><style>phase-paint{display:block;height:140px}</style><phase-paint portable></phase-paint>')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
  await page.goto('https://offline.test/index.html')
  const halves=[{key:'west',request:request(23920,18360,5400,5600)},
                {key:'east',request:request(29040,18360,5120,5600)}]
  writeFileSync(path('seam.json'),JSON.stringify(halves))
  execFileSync(process.execPath,['sdk/offline.mjs','--archive',path('fjord.pi'),path('seam.json'),path('water.ps')])
  const sizes=await page.evaluate(async({views,id,halves})=>{
    const {openStaticRegions}=await import('./panorama/regions.mjs')
    const {prepareRegionCollection}=await import('./element.mjs')
    const reader=await openStaticRegions(name=>fetch('./fjord-groups/'+name))
    const book=window.book=await prepareRegionCollection(reader,views,{expectedId:id})
    const bad=await prepareRegionCollection(reader,views,{maxBytes:book.bytes-1}).then(()=>false,e=>/budget/.test(e.message))
    if(!bad)throw Error('Short budget accepted')
    window.seam=await prepareRegionCollection(reader,halves)
    window.el=document.querySelector('phase-paint')
    reader.clear()
    return book.cuts.map(c=>c.bytes)
  },{views,id,halves})
  assert.ok(stored.every((n,i)=>n<sizes[i]))
  console.log('Stored media bytes before base64',stored,'complete HTML',Buffer.byteLength(html))
  await page.context().setOffline(true)
  page.on('request',req=>traffic.push(req.url()))
  const read=()=>page.evaluate(()=>{
    const c=document.querySelector('phase-paint canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  })
  const across={...water,sample:(1n<<64n)-1n,phases:{boat:[1,2],tide:[1,3]}}
  const joinResult=await page.evaluate(async q=>{
    const key=await el.selectCovered(seam,q)
    const cut=await seam.resolve(q)
    if(key!==null||cut.key!==null)throw Error('Expected a composite view')
    const data=seam.archive()
    data.fill(0)
    const out={archive:Array.from(seam.archive()),media:Array.from(cut.media),record:Array.from(el.saveView())}
    seam.close()
    return out
  },across)
  assert.deepEqual(Buffer.from(joinResult.archive),readFileSync(path('water.ps')))
  const joined=Buffer.from(oracle.draw(across))
  assert.deepEqual(Buffer.from(await read()),joined)
  writeFileSync(path('joined.pp'),Buffer.from(joinResult.media))
  writeFileSync(path('joined.pr'),Buffer.from(joinResult.record))
  assert.ok(execFileSync('sdk/native/out/mole',[path('joined.pp'),'--request',path('joined.pr')]).equals(joined))
  console.log('Overlapping cuts in a shared archive',joinResult.archive.length,'bytes')
  const held={...inset,sample:617n,phases:{boat:[1,2]}}
  assert.equal(await page.evaluate(q=>el.selectCovered(book,q),held),sizes[2]<sizes[1]?'inset':'water')
  assert.deepEqual(Buffer.from(await read()),Buffer.from(oracle.draw(held)))
  await page.evaluate(async({water,inset,gap})=>{
    await el.selectFrom(book,'water')
    const original=el.querySelector('canvas')
    if(await el.selectCovered(book,inset)!=='water'||el.querySelector('canvas')!==original)
      throw Error('Reopened a covered view')
    const data=original.toDataURL(),saved=el.saveView()
    const result=await el.selectCovered(book,gap).then(()=>null,e=>e.code)
    if(result!=='PP_NO_COVERAGE'||data!==original.toDataURL()||!saved.every((v,i)=>v===el.saveView()[i]))
      throw Error('Missing view replaced active scene')
    el.play()
    await el.selectCovered(book,gap).catch(()=>{})
    if(!el.inspectView().playing)throw Error('Stopped playback')
    el.pause()
  },{water,inset,gap})
  assert.equal(await page.evaluate(q=>el.selectCovered(book,q),town),'town')
  await page.evaluate(()=>book.close())
  await assert.rejects(page.evaluate(q=>el.selectCovered(book,q),water),/open region/)
  assert.deepEqual(Buffer.from(await read()),Buffer.from(oracle.draw(town)))
  await page.close()

  execFileSync(process.execPath,['sdk/offline.mjs',path('shared.html'),path('water.ps')])
  const local=await browser.newPage({offline:true})
  local.setDefaultTimeout(5000)
  local.on('pageerror',e=>errors.push(String(e)))
  local.on('request',req=>{if(/^https?:/.test(req.url()))traffic.push(req.url())})
  await local.goto(pathToFileURL(path('shared.html')).href)
  await local.waitForSelector('#controls:enabled')
  const picture=()=>local.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  })
  await local.click('#step')
  async function pan(q){
    await local.evaluate(q=>{
      for(const [name,value] of Object.entries({...q.viewport,outputWidth:q.outputWidth,outputHeight:q.outputHeight}))
        document.getElementById(name).value=value
      document.querySelector('[data-clock="boat"]').value='1/2'
      document.getElementById('camera').requestSubmit()
    },q)
    await local.waitForSelector('#controls:enabled')
  }
  await pan(water)
  const actual=Buffer.from(oracle.draw({...water,sample:1n,phases:{boat:[1,2]}}))
  assert.ok(actual.equals(Buffer.from(await picture())))
  const savedView=local.waitForEvent('download')
  await local.click('#save')
  await (await savedView).saveAs(path('from-browser.pr'))
  const fromArchive=execFileSync('sdk/native/out/mole',['--region',path('water.ps'),'23920','18360','10240','5600','--request',path('from-browser.pr')])
  assert.ok(fromArchive.equals(actual))
  await pan(gap)
  assert.match(await local.textContent('#error'),/outside/)
  assert.ok(actual.equals(Buffer.from(await picture())))
  await local.reload()
  await local.waitForSelector('#controls:enabled')
  await local.setInputFiles('#view',path('from-browser.pr'))
  await local.waitForSelector('#controls:enabled')
  assert.ok(actual.equals(Buffer.from(await picture())))
  await local.close()
  const file=await browser.newPage({offline:true,reducedMotion:'reduce'})
  file.setDefaultTimeout(5000)
  file.on('pageerror',e=>errors.push(String(e)))
  file.on('request',req=>{if(/^https?:/.test(req.url()))traffic.push(req.url())})
  await file.goto(pathToFileURL(path('book.html')).href)
  await file.waitForSelector('#collection:enabled')
  const move=async(q,reader=file)=>{
    await reader.evaluate(q=>{
      for(const [name,value] of Object.entries(q.viewport))document.getElementById(name).value=value
      document.querySelector('[data-clock="boat"]').value='1/2'
      document.getElementById('camera').requestSubmit()
    },q)
    await reader.waitForSelector('#collection:enabled')
  }
  await file.click('#step')
  await move(water)
  assert.equal(await file.inputValue('#collection'),'1')
  await move(inset)
  assert.equal(await file.inputValue('#collection'),'1')
  const pixels=()=>file.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  })
  const expected=Buffer.from(oracle.draw({...held,sample:1n}))
  assert.deepEqual(Buffer.from(await pixels()),expected)
  await move(gap)
  assert.match(await file.textContent('#error'),/outside/)
  assert.deepEqual(Buffer.from(await pixels()),expected)
  const download=file.waitForEvent('download')
  await file.click('#positions')
  await (await download).saveAs(path('positions.json'))
  const args=['--collection',path('data'),path('positions.json')]
  const readers=[['sdk/native/out/mole',...args],['python3','-B','sdk/independent/collection.py',...args.slice(1)]]
  if(process.env.PP_COLLECTION_LINUX)readers.push([process.env.PP_COLLECTION_LINUX,...args])
  if(process.env.PP_COLLECTION_ARM)readers.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM,...args])
  for(const [cmd,...a] of readers)assert.ok(execFileSync(cmd,a).equals(expected),cmd)
  // Use only the first saved camera as input. The destination has no
  // position yet, so the reader must find and verify it on disk.
  const saved=JSON.parse(readFileSync(path('positions.json')))
  saved.views=saved.views.filter(([i])=>i===saved.current)
  writeFileSync(path('single.json'),JSON.stringify(saved))
  const cli=['-B','sdk/independent/collection.py',path('data'),path('single.json')]
  const route=['--region','44400','8880','20640','8640']
  const target=Buffer.from(oracle.draw({...town,sample:1n,phases:{boat:[1,2]}}))
  for(const flags of [[],['--native','sdk/native/out/mole']]){
    assert.ok(execFileSync('python3',[...cli,...route,...flags]).equals(target))
  }
  const moved=execFileSync('python3',[...cli,...route,'--save'])
  assert.equal(JSON.parse(moved).current,0)
  writeFileSync(path('return.json'),moved)
  assert.ok(execFileSync('sdk/native/out/mole',['--collection',path('data'),path('return.json')]).equals(target))
  function reject(args,reason){
    const p=spawnSync('python3',[...cli,...args])
    assert.equal(p.status,2)
    assert.equal(p.stdout.length,0)
    assert.match(p.stderr.toString(),reason)
  }
  reject(['--region','0','0','32','32'],/outside/)
  const manifest=JSON.parse(readFileSync(path('data/regions.json')))
  manifest.cuts[0].coverage.x--
  writeFileSync(path('data/regions.json'),JSON.stringify(manifest))
  reject(['--region','44400','8880','120','80'],/incompatible region/)
  writeFileSync(path('data/0.pp'),'broken')
  reject(route,/outside/)
  // Corrupt the preferred member before opening the file. The next
  // covering member must win without a network retry. Then lose both.
  let damaged=html
  for(const index of [2,1]){
    damaged=damaged.replace('id="media'+index+'">H4s','id="media'+index+'">AAA')
    const name='damaged'+index+'.html'
    writeFileSync(path(name),damaged)
    const reader=await browser.newPage({offline:true})
    reader.setDefaultTimeout(5000)
    reader.on('pageerror',e=>errors.push(String(e)))
    await reader.goto(pathToFileURL(path(name)).href)
    await reader.waitForSelector('#collection:enabled')
    const before=await reader.evaluate(()=>document.querySelector('canvas').toDataURL())
    await move(inset,reader)
    assert.match(await reader.textContent('#collectionStatus'),/damaged/)
    assert.equal(await reader.inputValue('#collection'),index===2?'1':'0')
    if(index===1){
      assert.match(await reader.textContent('#error'),/outside/)
      assert.equal(await reader.evaluate(()=>document.querySelector('canvas').toDataURL()),before)
    }
    await reader.close()
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(traffic,[])
  console.log('Offline region routing, held subview, preserved frame, playback and positions passed',sizes,readers.length)
}finally{
  await browser?.close()
  oracle.close();scene.close()
  rmSync(root,{recursive:true,force:true})
}
