// Author-side cross-check. The archive itself contains no SDK code.
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {build} from '../build.mjs'
import assert from 'node:assert/strict'

const root=mkdtempSync(join(tmpdir(),'check-corpus-'))
const cases=JSON.parse(readFileSync(join(process.argv[2],'cases.json')))
const cameras=JSON.parse(readFileSync(join(process.argv[2],'cameras.json')))
const grid=JSON.parse(readFileSync(join(process.argv[2],'grid.json')))
const gridFiles={}
for(const row of grid)for(const path of [row.painting,'grid-'+row.name+'.pr'])
  gridFiles[path]??=readFileSync(join(process.argv[2],path),'base64')
const cameraFiles={}
for(const row of cameras)for(const path of [row.painting,row.request])
  cameraFiles[path]??=readFileSync(join(process.argv[2],path),'base64')
const files={}
for(const row of cases)for(const path of [row.painting,row.request,row.pixels]){
  if(path)files[path]??=readFileSync(join(process.argv[2],path),'base64')
}
let browser
try{
  await build(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  const origin='https://corpus.test'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    return route.fulfill({path:join(root,url.pathname)})
  })
  await page.goto(origin)
  await page.evaluate(async()=>{
    window.openEdition=(await import('./request.mjs')).openEdition
    const load=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer())
    window.modules={life:await load('./life.wasm'),indexed:await load('./pack.wasm')}
    await import('./panorama/index.mjs')
    await import('./indexed.mjs')
  })
  await page.context().setOffline(true)
  const totals=await page.evaluate(async({cases,files})=>{
    const bytes=path=>Uint8Array.from(atob(files[path]),c=>c.charCodeAt(0))
    let pass=0,rejected=0,invalid=0
    const reasons={}
    for(const row of cases){
      const wire=bytes(row.painting)
      let scene
      try{scene=await openEdition(wire,modules)}
      catch(error){
        if(row.stage!=='media'||![Error,RangeError,TypeError].includes(error.constructor))throw error
        reasons[row.painting]=[error.name,error.message]
        invalid++
        continue
      }
      try{
        if(row.stage==='media')throw Error('Opened invalid painting '+row.painting)
        let q
        try{q=scene.restore(bytes(row.request))}
        catch(error){
          if(!row.reject||!(error instanceof RangeError))throw error
          rejected++
          continue
        }
        if(row.reject)throw Error('Accepted '+row.request)
        for(const [kind,work] of [['frame',scene.preflight(q)],['playback',scene.preflightPlayback(q)]]){
          const expected=row[kind]
          if(Object.keys(work).length!==Object.keys(expected).length||
             Object.keys(expected).some(key=>work[key]!==expected[key]))throw Error(kind+' mismatch '+row.request)
        }
        const fitted=scene.save(scene.fitPlayback(q,{outputBytes:4096}).request)
        if(Array.from(fitted,b=>b.toString(16).padStart(2,'0')).join('')!==row.fit)
          throw Error('Fitted PR01 mismatch '+row.request)
        const renderer=await scene.createRenderer()
        try{
          const pixels=renderer.draw(q),expected=bytes(row.pixels)
          if(pixels.length!==expected.length||!pixels.every((v,i)=>v===expected[i]))
            throw Error('Pixel mismatch '+row.request)
          if(JSON.stringify(renderer.events(q))!==JSON.stringify(row.events))
            throw Error('Event mismatch '+row.request)
          pass++
        }finally{renderer.close()}
      }finally{scene.close()}
    }
    return [[pass,rejected,invalid],reasons]
  },{cases,files})
  assert.deepEqual(totals[0],[35,26,30])
  const expected={
    directory:['RangeError','PP01 checksum mismatch'],
    metadata:['RangeError','Ambiguous metadata'],
    count:['RangeError','Invalid gzip trailer'],
    LFB1:['Error','Invalid LFB1 program'],LFD1:['Error','Invalid LFB1 program'],
    QFP1:['RangeError','Invalid QFP1 program'],QFP2:['RangeError','Invalid QFP2 expansion'],
    PN01:['RangeError','Invalid PN01']
  }
  for(const [name,reason] of Object.entries(totals[1])){
    const [format,label]=name.slice(0,-3).split('-media-')
    if(label==='gzip'){
      assert.equal(reason[0],'TypeError')
      assert.match(reason[1],/incorrect data check|compressed data was not valid/i)
    }else assert.deepEqual(reason,expected[label]??expected[format],name)
  }
  assert.equal(Object.keys(totals[1]).length,30)
  const compact=await page.evaluate(async({grid,files})=>{
    const bytes=path=>Uint8Array.from(atob(files[path]),c=>c.charCodeAt(0))
    const hex=data=>Array.from(data,b=>b.toString(16).padStart(2,'0')).join('')
    let drawn=0,refused=0,oversized=0
    for(const row of grid){
      const limits={maxGridPixels:row.cells,maxGridStrips:row.passes}
      const scene=await openEdition(bytes(row.painting),{...modules,limits})
      try{
        const q=scene.restore(bytes('grid-'+row.name+'.pr'))
        let fit
        try{fit=scene.fitPlayback(q,{outputBytes:row.bytes,maxSpans:row.spans})}
        catch(error){
          if(!row.reject||error.code!=='PP_WORK_LIMIT')throw error
          refused++
          continue
        }
        if(row.reject||hex(scene.save(fit.request))!==row.fit)throw Error('Compact fit '+row.name)
        if(Object.keys(fit.work).length!==Object.keys(row.work).length||
          Object.keys(row.work).some(k=>fit.work[k]!==row.work[k]))throw Error('Compact work '+row.name)
        if(hex(scene.save(q))!==row.fit){
          try{scene.preflightPlayback(q);throw Error('Unexpected exact fit '+row.name)}
          catch(error){if(error.code!=='PP_WORK_LIMIT')throw error}
          oversized++
        }
        const renderer=await scene.createRenderer()
        try{
          const frame=renderer.draw(fit.request)
          if(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',frame)))!==row.rgba256)
            throw Error('Compact pixels '+row.name)
          drawn++
        }finally{renderer.close()}
      }finally{scene.close()}
    }
    return {drawn,refused,oversized}
  },{grid,files:gridFiles})
  assert.deepEqual(compact,{drawn:10,refused:2,oversized:5})
  console.log('Offline Chromium compact grids',compact)
  for(const policy of ['compact','adaptive','fixed','trim']){
    const paths=await page.evaluate(async({cameras,files,policy})=>{
      const bytes=path=>Uint8Array.from(atob(files[path]),c=>c.charCodeAt(0))
      let frames=0,paintings=0
      for(const name of new Set(cameras.map(row=>row.painting))){
        const scene=await openEdition(bytes(name),{...modules,patches:'view',
          indexedScratch:policy==='adaptive'||policy==='trim'?'adaptive':'fixed',
          limits:{...policy==='compact'?{maxGridPixels:137*55}:{},maxPixels:3440*1440}})
        const renderer=await scene.createRenderer()
        try{
          if(policy==='trim')renderer.updateIndexed({outputWidth:1720,outputHeight:720})
          let index=0
          for(const row of cameras.filter(r=>r.painting===name)){
            if(policy==='trim'&&index++%7===0){
              const available=renderer.reclaimableBytes
              if(!available||renderer.trimIndexed()!==available||renderer.reclaimableBytes)
                throw Error('Camera trim failed '+row.request)
            }
            const q=scene.restore(bytes(row.request))
            const {rgba}=renderer.updateIndexed(q)
            const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',rgba))
            if(rgba.length!==4*row.width*row.height||renderer.events(q).length||
               Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==row.rgba256)
              throw Error('Camera mismatch '+row.request)
            frames++
          }
          paintings++
        }finally{renderer.close();scene.close()}
      }
      return {frames,paintings}
    },{cameras,files:cameraFiles,policy})
    assert.deepEqual(paths,{frames:126,paintings:3})
    console.log('Offline Chromium retained cameras',policy,paths)
  }
  console.log('Offline Chromium',totals[0])
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
