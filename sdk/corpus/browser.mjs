// Author-side cross-check. The archive itself contains no SDK code.
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {build} from '../build.mjs'
import assert from 'node:assert/strict'

const root=mkdtempSync(join(tmpdir(),'check-corpus-'))
const cases=JSON.parse(readFileSync(join(process.argv[2],'cases.json')))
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
    let pass=0,rejected=0
    for(const row of cases){
      const scene=await openEdition(bytes(row.painting),modules)
      try{
        let q
        try{q=scene.restore(bytes(row.request))}
        catch(error){
          if(!row.reject||!(error instanceof RangeError))throw error
          rejected++
          continue
        }
        if(row.reject)throw Error('Accepted '+row.request)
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
    return [pass,rejected]
  },{cases,files})
  assert.deepEqual(totals,[35,26])
  console.log('Offline Chromium',totals)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
