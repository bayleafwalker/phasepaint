// Linux Chromium. Run each policy in a fresh browser, with identical PR01 inputs.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'
import {memory} from './browser-memory.mjs'
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-wide-'))
const path=name=>join(root,name)
const names=['lfb','lfd','qfp1','qfp2']
const outputWidth=3440,outputHeight=1440
const expected=[]
async function run(drop){
  writeFileSync(path('wide.html'),`<!doctype html><style>
    body{margin:0;height:3000px}main{padding-top:1200px;display:grid;grid-template-columns:repeat(2,440px)}
    phase-paint{height:210px}canvas{width:430px;height:180px}</style>
    <script type=module src="./element.mjs"></script>
    <main ${drop?'data-phase-budget="300000000"':''}>`+
    names.map(name=>`<phase-paint src="${name}.pp" view-src="${name}.wide" suspend-after="30" stats></phase-paint>`).join('')+'</main>')
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--js-flags=--expose-gc']})
  try{
    const page=await browser.newPage({viewport:{width:960,height:500}})
    page.setDefaultTimeout(10000)
    const cdp=await browser.newBrowserCDPSession()
    const sample=async()=>{
      await page.evaluate(async()=>{
        for(let i=0;i<3;i++){await new Promise(r=>setTimeout(r,30));gc()}
      })
      return (await memory(method=>cdp.send(method))).pss
    }
    await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
    await page.goto('https://gallery.test/wide.html')
    await page.evaluate(()=>{
      window.framesDone=window.idle=0
      document.addEventListener('framesubmit',()=>{framesDone++;window.last=performance.now()},true)
      document.addEventListener('residencychange',e=>{if(e.detail.state==='suspended')idle++},true)
    })
    const baseline=await sample()
    await page.evaluate(()=>scrollTo(0,1200))
    await page.waitForFunction(()=>framesDone===4)
    const visible=await sample()
    const traffic=[]
    page.on('request',req=>traffic.push(req.url()))
    await page.context().setOffline(true)
    await page.evaluate(()=>scrollTo(0,0))
    await page.waitForFunction(()=>idle===4)
    const parked=await sample()
    const pixels=await page.evaluate(()=>Array.from(document.querySelectorAll('canvas'),c=>c.width*c.height))
    assert.deepEqual(pixels,names.map(()=>drop?0:outputWidth*outputHeight))
    await page.evaluate(()=>{window.start=performance.now();scrollTo(0,1200)})
    await page.waitForFunction(()=>framesDone===8)
    const ms=await page.evaluate(()=>last-start)
    const hashes=await page.evaluate(async()=>{
      const results=[]
      for(const canvas of document.querySelectorAll('canvas')){
        const bytes=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
        const digest=await crypto.subtle.digest('SHA-256',bytes)
        results.push(Array.from(new Uint8Array(digest)))
      }
      return results
    })
    assert.deepEqual(hashes,expected)
    assert.deepEqual(traffic,[])
    console.log({drop,baseline,visible,parked,releasedMB:(visible-parked)/1e6,ms})
  }finally{await browser.close()}
}
try{
  await build(root)
  fixtures(root)
  for(const name of names){
    const edition=await openEdition(readFileSync(path(name+'.pp')),{
      life:readFileSync(path('life.wasm')),indexed:readFileSync(path('pack.wasm'))})
    writeFileSync(path(name+'.wide'),edition.save({sample:617n,outputWidth,outputHeight}))
    edition.close()
    const rgba=execFileSync('sdk/native/out/mole',[path(name+'.pp'),'--request',path(name+'.wide')],{maxBuffer:24*1024*1024})
    assert.equal(rgba.length,outputWidth*outputHeight*4)
    expected.push(Array.from(createHash('sha256').update(rgba).digest()))
  }
  for(const drop of process.argv.includes('--reverse')?[true,false]:[false,true])await run(drop)
}finally{rmSync(root,{recursive:true,force:true})}
