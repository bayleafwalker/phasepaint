// Use the same large fixture as bench-static-upgrade. Failure injections
// run outside the timed processes. Verify actual saved requests natively.
import {readFileSync} from 'node:fs'
import {offline} from './offline.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import {withFirefox} from '../assurance/firefox.mjs'

async function snapshot(){
  const canvas=document.querySelector('canvas')
  const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)))
}
export async function checkWorker({url,upgrade,requests,path}){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  const expected=(name='zero.pr')=>{
    const pixels=execFileSync('sdk/native/out/mole',[path('edition/detail.pp'),'--request',path(name)])
    return Array.from(createHash('sha256').update(pixels).digest())
  }
  try{
    for(const mode of ['blocked','failed','cancel']){
      requests.length=0
      const page=await browser.newPage()
      page.setDefaultTimeout(7500)
      await page.goto(url)
      await page.waitForSelector('#detail:enabled')
      await page.evaluate(mode=>{
        window.tried=window.stopped=0
        window.Worker=class{
          constructor(){
            tried++
            if(mode==='blocked')throw Error('Blocked for test')
          }
          postMessage(){
            if(mode==='failed')queueMicrotask(()=>this.onmessage({data:{error:'Injected worker failure'}}))
          }
          terminate(){stopped++}
        }
      },mode)
      const before=await page.evaluate(snapshot)
      await page.click('#detail')
      await page.waitForFunction(()=>window.tried===1)
      if(mode==='cancel'){
        await page.click('#detail')
        await page.waitForFunction(()=>document.querySelector('#detailStatus').textContent.includes('cancelled'))
        assert.deepEqual(await page.evaluate(snapshot),before)
        assert.ok(!requests.includes(upgrade.full.name))
      }else{
        await page.waitForFunction(()=>document.querySelector('#detailStatus').textContent==='Detail active')
        assert.equal(requests.includes(upgrade.full.name),mode==='failed')
        const download=page.waitForEvent('download')
        await page.click('#save')
        await (await download).saveAs(path('zero.pr'))
        assert.deepEqual(await page.evaluate(snapshot),expected())
        // Cross many export chunks on both the verified patch and full fallback.
        await page.context().setOffline(true)
        const saved=page.waitForEvent('download')
        await page.click('#saveOffline')
        const html=readFileSync(await (await saved).path())
        const reference=await offline(readFileSync(path('edition/detail.pp')),readFileSync(path('zero.pr')),{compact:true})
        assert.ok(html.equals(Buffer.from(reference)),'Offline detail export differs from the native-view file')
      }
      assert.equal(await page.evaluate(()=>window.stopped),mode==='blocked'?0:1)
      await page.close()
    }
    const playing=await browser.newPage()
    playing.setDefaultTimeout(7500)
    await playing.goto(url)
    await playing.waitForSelector('#detail:enabled')
    await playing.evaluate(()=>{
      window.checkpoints=0
      scheduler.yield=async()=>{
        if(++window.checkpoints===1)await new Promise(resolve=>{window.resumeValidation=resolve})
      }
    })
    await playing.click('#play')
    await playing.click('#detail')
    await playing.waitForFunction(()=>!!window.resumeValidation)
    const prior=await playing.inputValue('#sample')
    await playing.waitForFunction(prior=>document.querySelector('#sample').value!==prior,prior)
    await playing.evaluate(()=>window.resumeValidation())
    await playing.waitForFunction(()=>document.querySelector('#detailStatus').textContent==='Detail active')
    assert.equal(await playing.evaluate(()=>window.checkpoints),7)
    await playing.click('#play')
    const record=playing.waitForEvent('download')
    await playing.click('#save')
    await (await record).saveAs(path('playing.pr'))
    assert.ok(readFileSync(path('playing.pr')).readBigUInt64LE(12)>BigInt(prior))
    assert.deepEqual(await playing.evaluate(snapshot),expected('playing.pr'))
    await playing.close()
    console.log('Worker failures, cancellation, release and live validation handoff passed')
  }finally{await browser.close()}
  if(process.env.FIREFOX)await withFirefox(async({send,context,capabilities})=>{
    requests.length=0
    await send('browsingContext.navigate',{url,context,wait:'complete'})
    async function check(){
      const until=performance.now()+12000
      let launched=0
      const Original=Worker
      window.Worker=class extends Original{
        constructor(...args){super(...args);launched++}
      }
      while(true){
        const button=document.getElementById('detail')
        if(button?.textContent==='Load detail')button.click()
        if(document.getElementById('detailStatus')?.textContent==='Detail active')return launched
        if(performance.now()>until)throw Error('Worker timeout')
        await new Promise(resolve=>setTimeout(resolve,30))
      }
    }
    const result=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+check+')()'})
    assert.equal(result.type,'success',result.exceptionDetails?.text)
    assert.equal(result.result.value,1)
    assert.ok(requests.includes(upgrade.patch.name)&&!requests.includes(upgrade.full.name))
    const answer=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+snapshot+')().then(JSON.stringify)'})
    assert.deepEqual(JSON.parse(answer.result.value),expected())
    console.log('Firefox',capabilities.browserVersion,'worker and native frame passed')
  })
}
