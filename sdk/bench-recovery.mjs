// Real Chromium callbacks, synthetic main-thread occupancy. This measures
// submitted poses and never assumes that the display presented them.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {fixtures} from './portable-check.mjs'
import {offline} from './offline.mjs'
import {verifyProbe} from './verify-probe.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-recovery-'))
const path=name=>join(root,name)
let browser
try{
  fixtures(root)
  const html=await offline()
  writeFileSync(path('reader.html'),html)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const reverse=process.argv.includes('--reverse')
  for(const block of [0,65]){
    for(const baseline of [!reverse,reverse]){
      const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
      const errors=[]
      page.on('pageerror',e=>errors.push(String(e)))
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
      await page.goto(pathToFileURL(path('reader.html')).href)
      for(const [id,file] of [['painting','lfb.pp'],['view','lfb-1.resume']]){
        await page.setInputFiles('#'+id,path(file))
        await page.waitForFunction(()=>!document.querySelector('#painting').disabled)
        assert.equal(await page.textContent('#error'),'')
      }
      await page.selectOption('#seconds','30')
      await page.evaluate(({block,baseline})=>{
        const timer=window.setTimeout.bind(window)
        const stats=window.stats={long:0,short:0,stalls:0}
        window.setTimeout=(fn,ms,...args)=>{
          if(ms>1&&ms<=25){
            stats.short++
            // Only the new recovery path requests 2–25 ms. Replay
            // the old frame wait for the control. Never cancel here.
            if(baseline)return requestAnimationFrame(()=>fn(...args))
          }
          if(ms<=25)return timer(fn,ms,...args)
          stats.long++
          if(!block||stats.long%5)return timer(fn,ms,...args)
          return timer(()=>{
            stats.stalls++
            const end=performance.now()+block
            while(performance.now()<end){}
            fn(...args)
          },ms)
        }
        document.querySelector('#timed').click()
      },{block,baseline})
      await page.waitForSelector('#download:visible',{timeout:90000})
      const stats=await page.evaluate(()=>window.stats)
      const download=page.waitForEvent('download')
      await page.click('#download')
      const data=readFileSync(await (await download).path())
      await page.close()
      assert.deepEqual(errors,[])
      writeFileSync(path('trace.json'),data)
      const trace=JSON.parse(data)
      const result=await verifyProbe(path('lfb.pp'),trace,undefined,{scan:true,replayDamage:true})
      const audit=JSON.parse(execFileSync('python3',['-B','sdk/independent/playback.py',
        path('lfb.pp'),path('trace.json'),'--scan-poses']))
      assert.deepEqual(audit.poses,result.poses)
      for(const field of ['expiredBySubmit','expiredAfterSubmit'])assert.equal(audit[field],result[field])
      assert.equal(result.samples,4320)
      assert.equal(stats.stalls,block?Math.floor(stats.long/5):0)
      assert.equal(stats.long+stats.short+result.wakes.retries,result.wakes.timers)
      if(block)assert.ok(stats.stalls>0&&stats.short>0)
      const {draws,wakes,expiredBySubmit,expiredAfterSubmit,poses}=result
      console.log(JSON.stringify({block,policy:baseline?'frame':'timer',...stats,
        callbacks:wakes.frames+wakes.timers,draws,expiredBySubmit,expiredAfterSubmit,...poses}))
    }
  }
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
