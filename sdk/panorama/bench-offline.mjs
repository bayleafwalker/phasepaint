// Exercise the bundled file reader with the network disabled. Time both
// modes before starting reference playback so replay can't contend with it.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'
import {offline} from '../offline.mjs'
import {verifyProbe} from '../verify-probe.mjs'
import {unpackReport} from '../probe.mjs'
import {painting} from './painting.mjs'

const running=process.env.PP_CLOCK??'boat'
const bytes=await packMedia(gzipSync(painting()))
const scene=await openEdition(bytes)
assert.ok(running==='all'||scene.info.clocks.includes(running))
const phases=running==='all'?{}:Object.fromEntries(scene.info.clocks.filter(c=>c!==running).map(c=>[c,[0,1]]))
const view=scene.save({sample:0n,outputWidth:3440,outputHeight:1440,phases})
scene.close()
const folder=mkdtempSync(join(tmpdir(),'pp-offline-panorama-'))
const html=join(folder,'sample.html'),file=join(folder,'sample.pp')
let browser
try{
  writeFileSync(file,bytes)
  writeFileSync(html,await offline(bytes,view))
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const reports=[],errors=[]
  console.log(browser.version(),running)
  for(const retain of process.env.PP_REVERSE?[true,false]:[false,true]){
    const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
    page.on('pageerror',error=>errors.push(String(error)))
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
    await page.goto(pathToFileURL(html).href)
    assert.equal(await page.textContent('#error'),'')
    assert.ok(await page.isChecked('#retain'))
    await page.setChecked('#retain',retain)
    await page.click('#timed')
    await page.waitForSelector('#download:visible',{timeout:90000})
    const download=page.waitForEvent('download')
    await page.click('#download')
    const report=JSON.parse(readFileSync(await (await download).path()))
    assert.equal(report.panorama.mode,retain?'retained':'full')
    assert.deepEqual(report.request,Array.from(view))
    assert.equal(report.seconds,30)
    assert.equal(report.samples,720)
    assert.equal(await page.inputValue('#sample'),'0')
    console.log(await page.textContent('#result'))
    reports.push(report)
    await page.close()
  }
  assert.deepEqual(errors,[])
  for(const report of reports){
    const checked=await verifyProbe(file,report,undefined,{replayDamage:true})
    const {rows}=unpackReport(report)
    const times=rows.map(r=>r.submitMs).sort((a,b)=>a-b)
    console.log(report.panorama.mode,JSON.stringify({...checked,
      medianMs:times[Math.floor(times.length/2)],pixelsDrawn:report.panorama.pixelsDrawn}))
  }
}finally{
  await browser?.close()
  rmSync(folder,{recursive:true,force:true})
}
