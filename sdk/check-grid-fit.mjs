// Fit a native camera without disturbing playback, return the accepted PR01
// to the native host, then replay its independently fitted record offline.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-grid-')),file=name=>join(root,name)
let browser
try{
  await build(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  const traffic=[]
  await page.route('https://grid.test/**',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    traffic.push(name)
    return route.fulfill({path:file(name)})
  })
  writeFileSync(file('fit.html'),`<!doctype html>
    <script type=module src="./element.mjs"></script>
    <style>phase-paint{display:block;width:200px;height:120px}canvas{width:100%}</style>
    <phase-paint quality="auto" playback-limits='{"maxGridPixels":4608}' src="light.pp"></phase-paint>
    <phase-paint portable src="north-mole.pp"></phase-paint>
    <phase-paint quality="auto" playback-limits='{"maxGridPixels":4608,"maxGridStrips":2}' src="light.pp"></phase-paint>`)
  await page.goto('https://grid.test/fit.html')
  await page.waitForFunction(()=>document.querySelectorAll('canvas').length===3)
  await page.context().setOffline(true)
  const count=traffic.length
  const cases=[
    [0,[1600,650,96,48,3440,1440],19814400],
    [0,[1600,650,97,48,3440,1440],19814400],
    [0,[50,19,1600,9,1333,997],600000],
    [0,[80,96,5,600,3440,1440],800000],
    [0,[0,0,1720,720,3440,1440],4],
    [2,[1600,650,97,48,3440,1440],19814400],
    [1,[7,4,73,41,999,481],50000]
  ]
  for(const [index,view,bytes] of cases){
    const strips=index===2?['--grid-pixels','4608','--grid-strips','2']:[]
    const src=file(index===1?'north-mole.pp':'light.pp')
    const native=(...args)=>execFileSync('sdk/native/out/mole',[src,...args],{maxBuffer:24*1024*1024,stdio:['ignore','pipe','pipe']})
    const original=native('--save','--view',...view.map(String),'--sample','18446744073709551615',
      ...index===1?['--hold','turn','2','5']:[])
    writeFileSync(file('original.pr'),original)
    const result=native('--fit','--from',file('original.pr'),'--output-bytes',String(bytes),
      ...index?strips:['--grid-pixels','4608'])
    const standalone=execFileSync('python3',['-B','sdk/independent/bounds.py',src,file('original.pr'),
      '--fit','--output-bytes',String(bytes),...index?strips:['--grid-pixels','4608']])
    assert.deepEqual(standalone,result)
    const observed=await page.evaluate(async({index,original,result,bytes})=>{
      const el=document.querySelectorAll('phase-paint')[index]
      const before=String(el.saveView())
      const fit=el.fitPlayback(Uint8Array.from(original),{outputBytes:bytes})
      if(String(el.saveView())!==before)throw Error('Fitting changed the live camera')
      let refused=false
      try{el.fitPlayback(fit.request,{outputBytes:3})}catch(e){refused=e.code==='PP_WORK_LIMIT'}
      if(!refused)throw Error('Accepted a subpixel budget')
      await el.setView(fit.request)
      const record=Array.from(el.saveView())
      const canvas=el.querySelector('canvas')
      async function digest(){
        const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)))
      }
      const hash=await digest()
      await el.seek(0)
      await el.restoreView(Uint8Array.from(result))
      if(String(hash)!==String(await digest()))throw Error('Native return pixels differ')
      return {record,hash,dimensions:[canvas.width,canvas.height]}
    },{index,original:Array.from(original),result:Array.from(result),bytes})
    assert.deepEqual(Buffer.from(observed.record),result)
    writeFileSync(file('return.pr'),Buffer.from(observed.record))
    const rgba=native('--request',file('return.pr'))
    if(index===2){
      assert.deepEqual(observed.dimensions,[3440,1440])
      assert.ok(native('--request',file('return.pr'),...strips).equals(rgba))
      assert.throws(()=>native('--request',file('return.pr'),...strips.slice(0,-1),'1'))
    }
    assert.deepEqual(observed.hash,Array.from(createHash('sha256').update(rgba).digest()))
    console.log(view.join(','),bytes,observed.dimensions)
  }
  assert.equal(traffic.length,count)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
