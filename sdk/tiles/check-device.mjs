import {audit} from './evidence.mjs'
import {serveDevice} from './device.mjs'
import {withTabs} from './tabs.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'

const {url,close}=await serveDevice(process.argv[2])
try{
  await withTabs(url,async({send,js,switchTab,sessionId})=>{
    if(process.argv.includes('--reduce'))await send('Emulation.setEmulatedMedia',
      {features:[{name:'prefers-reduced-motion',value:'reduce'}]},sessionId)
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true},sessionId)
    const deadline=Date.now()+100000
    let stage=''
    while(Date.now()<deadline){
      const current=await js('document.body?.dataset.stage')
      if(current&&current!==stage){
        stage=current
        if(stage==='ready')await js('document.getElementById("start").click()')
        if(stage==='failed')throw Error(await js('document.getElementById("details").textContent'))
        if(stage.startsWith('hide-')){
          await switchTab(true)
          await delay(3200)
          await switchTab(false)
        }
        if(stage==='done')break
      }
      await delay(50)
    }
    assert.equal(stage,'done')
    const report=await js('window.readingReport')
    assert.equal(report.passes.length,4)
    assert.equal(report.trace.filter(e=>e.kind==='resume-check').length,2)
    if(process.argv.includes('--reduce'))assert.equal(report.trace.filter(e=>e.kind==='preference').length,2)
    audit(report)
    const altered=structuredClone(report)
    altered.network.push(altered.network[0])
    assert.throws(()=>audit(altered),/Late network/)
    altered.network.pop()
    altered.trace.find(e=>e.kind==='write').hidden=true
    assert.throws(()=>audit(altered),/Hidden/)
    assert.equal((await fetch(url+'uhd/life.wasm')).status,503)
    assert.equal((await fetch(url+'README.md',{method:'POST'})).status,403)
    if(process.argv[3]&&!process.argv[3].startsWith('--'))
      writeFileSync(process.argv[3],JSON.stringify(report,null,2),{flag:'wx'})
    console.log(JSON.stringify({passes:report.passes,resumes:report.trace.filter(e=>e.kind==='resume-check'),
      network:report.network.length,bytes:report.network.reduce((n,r)=>n+r.bytes,0)}))
  })
}finally{close()}
