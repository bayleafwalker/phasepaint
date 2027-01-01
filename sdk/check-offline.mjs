import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {fixtures,portableCheck} from './portable-check.mjs'
import assert from 'node:assert/strict'
import {verifyProbe} from './verify-probe.mjs'
import {unpackReport} from './probe.mjs'
import {basicMole} from './edition.mjs'
import {packMedia} from './media/index.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-offline-'))
const path=name=>join(root,name)
let browser
try{
  writeFileSync(path('reader.html'),await offline())
  fixtures(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({offline:true,hasTouch:true,viewport:{width:390,height:844},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  page.setDefaultTimeout(5000)
  const load=async(id,file)=>{
    await page.setInputFiles('#'+id,path(file))
    await page.waitForFunction(()=>!document.querySelector('#painting').disabled)
    assert.deepEqual(errors,[])
  }
  const pixels=async()=>Buffer.from(await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  }))
  const save=async()=>{
    const download=page.waitForEvent('download')
    await page.click('#save')
    return readFileSync(await (await download).path())
  }
  await assert.rejects(portableCheck(root,'true'),/Native frame length/)
  const kit=await portableCheck(root)
  for(const [html,expected] of [
    [kit.replace('if(!same(actual,','actual[0]^=1; if(!same(actual,'),/Failed .*Pixels differ/],
    [kit.replace('if(canvas.width!==view.width','if(view.width===199)view.width=131; if(canvas.width!==view.width'),
      /Failed .*pn view 6 .*Canvas dimensions differ/],
    [kit,/Passed .*24 saved/]
  ]){
    writeFileSync(path('kit.html'),html)
    await page.goto(pathToFileURL(path('kit.html')).href)
    await page.waitForSelector('#qualification[data-result]',{timeout:30000})
    assert.match(await page.textContent('#qualification'),expected)
    assert.deepEqual(errors,[])
  }
  await page.goto(pathToFileURL(path('reader.html')).href)
  assert.deepEqual(errors,[])
  // Start sample 288 at a pose boundary. Delay its first timer until
  // sample 309, with 17.67 ms left before sample 312. Pausing must
  // cancel the recovery and save the actual sample, even mid-hold.
  await load('painting','lfb.pp')
  await load('view','lfb-1.resume')
  const recovery=await page.evaluate(()=>{
    const play=document.getElementById('play')
    document.getElementById('step').click()
    const original=window.setTimeout,clear=window.clearTimeout
    let now=0,cancelled=false
    const queue=[]
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now})
    window.setTimeout=(fn,ms,...args)=>{
      if(ms>100)return original(fn,ms,...args)
      queue.push({ms,run:()=>fn(...args)})
      return -queue.length
    }
    window.clearTimeout=id=>{
      if(id===-2)cancelled=true
      else clear(id)
    }
    try{
      play.click()
      now=149
      queue[0].run()
      now=156
      play.click()
      return [queue.map(entry=>entry.ms),cancelled,document.getElementById('sample').value]
    }finally{
      delete performance.now
      window.setTimeout=original
      window.clearTimeout=clear
    }
  })
  assert.deepEqual(recovery,[[84,18],true,'310'])
  const recovered=await save()
  assert.equal(recovered.readBigUInt64LE(12),310n)
  writeFileSync(path('recovered.pr'),recovered)
  assert.deepEqual(await pixels(),execFileSync('sdk/native/out/mole',
    [path('lfb.pp'),'--request',path('recovered.pr')]))
  assert.deepEqual(errors,[])
  for(const name of ['qfp1','qfp2','pn','lfd','lfb']){
    await load('painting',name+'.pp')
    assert.equal(await page.textContent('#error'),'')
    assert.equal(await page.isVisible('#retain'),true)
    if(name.startsWith('qfp')){
      const [width,height]=await page.locator('canvas').evaluate(c=>[c.width,c.height])
      assert.ok(width<=390&&width*height<=131072)
      assert.equal(height,Math.round(width*720/1720))
    }
    assert.equal(await page.isVisible('#release'),name!=='pn')
    if(name!=='pn'){
      await load('view',name+'-97.resume')
      const record=await save(),before=await pixels()
      await page.click('#release')
      assert.equal(await page.textContent('#release'),'Restore renderer')
      assert.ok(await page.isDisabled('#play'))
      assert.ok((await pixels()).equals(before))
      await page.evaluate(()=>{
        const button=document.querySelector('#release')
        button.click()
        button.click()
      })
      await page.waitForFunction(()=>document.querySelector('#error').textContent==='Restore cancelled.')
      assert.equal(await page.textContent('#release'),'Restore renderer')
      assert.ok((await pixels()).equals(before))
      await page.evaluate(()=>{
        const canvas=document.querySelector('canvas')
        canvas.dispatchEvent(new Event('contextlost'))
        canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height)
        canvas.dispatchEvent(new Event('contextrestored'))
      })
      await page.click('#release')
      await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('second callback'))
      assert.ok((await pixels()).equals(before))
      assert.deepEqual(await save(),record)
      console.log(name,await page.textContent('#status'))
    }
    for(const step of [1,97]){
      const base=name+'-'+step
      await load('view',base+'.resume')
      assert.equal(await page.textContent('#error'),'')
      assert.deepEqual(await save(),readFileSync(path(base+'.resume')))
      const frames=readFileSync(path(base+'.frames')),size=frames.length/12
      for(let i=0;i<3;i++){
        if(i&&step===1)await page.click('#step')
        if(i&&step!==1){
          await page.fill('#sample',String(287+i*step))
          await page.click('form button')
        }
        assert.ok((await pixels()).equals(frames.subarray(i*size,(i+1)*size)),base+' frame '+i)
      }
    }
    await load('view',name+'-18446744073709551615.pr')
    assert.ok(await page.isDisabled('#play'))
    assert.ok((await pixels()).equals(readFileSync(path(name+'-18446744073709551615.rgba'))))
    const before=await save()
    await load('view',name==='pn'?'lfb-1.resume':'pn-1.resume')
    assert.match(await page.textContent('#error'),/incompatible/)
    assert.deepEqual(await save(),before)
  }
  // The receiving browser needs only the two local files and its current view.
  writeFileSync(path('base.pp'),await packMedia(basicMole(readFileSync(
    'experiments/living/lifeblood/programs/north-mole.qfp.gz')),{clocks:['turn','swell']}))
  const reader='sdk/native/out/mole'
  const original=execFileSync(reader,[path('base.pp'),'--save','--view','4','3','70','40','105','60',
    '--sample','287','--hold','swell','3','7'])
  writeFileSync(path('original.pr'),original)
  await load('painting','base.pp')
  await load('view','original.pr')
  const basePixels=await pixels()
  assert.equal(await page.locator('#transfer').count(),1)
  await page.check('#sameBudget')
  for(const [file,message] of [['lfd.pp',/budget/],['pn.pp',/compatible/],['escaped-title.bin',/compatible/]]){
    await load('transfer',file)
    assert.match(await page.textContent('#error'),message)
    assert.deepEqual(await save(),original)
    assert.ok((await pixels()).equals(basePixels))
  }
  await page.uncheck('#sameBudget')
  await load('transfer','lfd.pp')
  assert.equal(await page.textContent('#error'),'')
  const migrated=execFileSync(reader,[path('lfd.pp'),'--fit','--from-base',path('base.pp'),path('original.pr')])
  assert.deepEqual(await save(),migrated)
  writeFileSync(path('migrated.pr'),migrated)
  assert.ok((await pixels()).equals(execFileSync(reader,[path('lfd.pp'),'--request',path('migrated.pr')])))
  await page.click('#play')
  await load('transfer','lfb.pp')
  assert.equal(await page.textContent('#play'),'Pause')
  await page.waitForFunction(()=>BigInt(document.querySelector('#sample').value)>287n)
  await page.click('#play')
  console.log('Offline layered transfer matched native PR01 and pixels, rejected excess work and incompatible media')
  await load('view','lfb-1.resume')
  await page.click('#play')
  await page.waitForFunction(()=>BigInt(document.querySelector('#sample').value)>287n)
  await page.click('#play')
  writeFileSync(path('paused.pr'),await save())
  const native=execFileSync('sdk/native/out/mole',[path('lfb.pp'),'--request',path('paused.pr')])
  assert.ok((await pixels()).equals(native))
  const media=readFileSync(path('lfb.pp'))
  await assert.rejects(offline(media,readFileSync(path('pn-1.resume'))),/incompatible/)
  writeFileSync(path('bundle.html'),await offline(media,readFileSync(path('paused.pr'))))
  await page.goto(pathToFileURL(path('bundle.html')).href)
  await page.waitForSelector('#controls:enabled')
  assert.ok((await pixels()).equals(native))
  assert.deepEqual(await save(),readFileSync(path('paused.pr')))
  await load('painting','qfp1.pp')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.click('#play')
  await page.waitForTimeout(300)
  assert.match(await page.textContent('#status'),/· 1 draw ·/)
  await page.click('#play')
  assert.ok(BigInt(await page.inputValue('#sample'))>0n)
  assert.match(await page.textContent('#status'),/· 1 draw ·/)
  await page.click('#play')
  await page.press('canvas','+')
  assert.equal(await page.textContent('#play'),'Pause')
  assert.equal(await page.inputValue('#width'),'860')
  await page.click('#play')
  // Drive the displayed controls. Decode the saved request in a fresh
  // native process and check every component of the transferred camera.
  await page.goto(pathToFileURL(path('reader.html')).href)
  await page.click('#controls summary')
  const fill=async values=>{
    for(const [key,value] of Object.entries(values))await page.fill('#'+key,String(value))
  }
  for(const name of ['qfp2','lfb','lfd']){
    await load('painting',name+'.pp')
    await fill({outputWidth:3440,outputHeight:1440})
    await page.click('#camera button[type=submit]')
    assert.equal(await page.textContent('#error'),'')
    await load('view',name+'-1.resume')
    await page.click('#play')
    await page.waitForTimeout(5200)
    assert.equal(await page.textContent('#play'),'Pause')
    assert.doesNotMatch(await page.textContent('#status'),/released/)
    await page.click('#play')
    const paused=await save(),beforeTrim=await pixels()
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('released'),null,{timeout:8000})
    assert.deepEqual(await save(),paused)
    assert.ok((await pixels()).equals(beforeTrim))
    await page.click('#step')
    writeFileSync(path('resumed.pr'),await save())
    const resumed=execFileSync(reader,[path(name+'.pp'),'--request',path('resumed.pr')])
    assert.ok((await pixels()).equals(resumed))
    console.log(name,'Offline trim preserved paused view and resumed at the native frame')
  }
  for(const [name,w,h] of [['pn',68800,28800],['lfb',96,48],['lfd',96,48],['qfp1',1720,720],['qfp2',1720,720]]){
    await load('painting',name+'.pp')
    await load('view',name+'-18446744073709551615.pr')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const rect={x:w-43,y:h-29,width:43,height:29,outputWidth:127,outputHeight:53}
    await fill(rect)
    const clocks=page.locator('#clocks input')
    if(await clocks.count()){
      await clocks.first().fill('1/0')
      await page.click('#camera button[type=submit]')
      assert.match(await page.textContent('#error'),/denominator/)
      await clocks.first().fill('3/7')
      await clocks.nth(1).fill('')
    }
    await page.click('#camera button[type=submit]')
    assert.equal(await page.textContent('#error'),'')
    const record=await save()
    assert.equal(record.readBigUInt64LE(12),(1n<<64n)-1n)
    assert.deepEqual(Object.values(rect).map((_,i)=>record.readUInt32LE(20+4*i)),Object.values(rect))
    if(await clocks.count()){
      assert.equal(record.length,104)
      assert.equal(record.readUInt32LE(92),3)
      assert.equal(record.readUInt32LE(96),7)
    }else assert.equal(record.length,48)
    writeFileSync(path('camera.pr'),record)
    const rendered=execFileSync('sdk/native/out/mole',[path(name+'.pp'),'--request',path('camera.pr')])
    assert.ok((await pixels()).equals(rendered),name)
    if(process.env.PP_ARM_READER){
      const arm=execFileSync('qemu-aarch64',[process.env.PP_ARM_READER,path(name+'.pp'),'--request',path('camera.pr')])
      assert.ok(arm.equals(rendered),name+' ARM64')
    }
    await fill({x:w-42})
    await page.click('#camera button[type=submit]')
    assert.match(await page.textContent('#error'),/inside the world/)
    assert.deepEqual(await save(),record)
    assert.ok((await pixels()).equals(rendered))
    await page.click('#reset')
    assert.equal(await page.inputValue('#x'),String(w-43))
    await page.click('#closer')
    assert.equal(await page.inputValue('#width'),'22')
    await page.click('#fit')
    assert.equal(await page.inputValue('#width'),String(w))
    if(await clocks.count())assert.equal(await clocks.first().inputValue(),'3/7')
    await page.locator('canvas').tap()
    assert.equal(await page.inputValue('#width'),String(w/2))
    await page.press('canvas','ArrowLeft')
    assert.equal(await page.inputValue('#x'),String(Math.round(w/4)-Math.round(w/8)))
    await page.click('#wider')
    assert.equal(await page.inputValue('#width'),String(w))
  }
  // A parked group enters the camera later. Preserve the full saved
  // frame until the reader explicitly chooses a playback grid.
  const crossing=path('crossing.pp')
  writeFileSync(crossing,'PN01'+JSON.stringify([
    'Crossing',320,160,24,[['move',17]],[[1,1,0,0,255,-1,0]],
    [[0,0,[160,0,0,0],Array(12800).fill([0,0,0,0,160,160])]],null,[]]))
  const record=sample=>execFileSync('sdk/native/out/mole',[crossing,'--save','--sample',String(sample),
    '--view','0','0','160','160','160','160'])
  writeFileSync(path('still.pr'),record(0))
  writeFileSync(path('over.pr'),record(8))
  await assert.rejects(offline(readFileSync(crossing),record(8)),{code:'PP_WORK_LIMIT'})
  await load('painting','crossing.pp')
  assert.equal(await page.inputValue('#outputWidth'),'300')
  assert.equal(await page.inputValue('#outputHeight'),'150')
  await load('view','still.pr')
  assert.match(await page.textContent('#work'),/Still view/)
  assert.ok(await page.isDisabled('#play')&&await page.isDisabled('#probe'))
  assert.match(await page.textContent('#smaller'),/150 × 150/)
  assert.deepEqual(await save(),record(0))
  const still=await pixels()
  await page.click('#step')
  assert.match(await page.textContent('#error'),/budget/)
  assert.equal(await page.inputValue('#sample'),'0')
  await load('view','over.pr')
  assert.match(await page.textContent('#error'),/budget/)
  assert.deepEqual(await save(),record(0))
  assert.ok((await pixels()).equals(still))
  await page.click('#smaller')
  assert.ok(await page.isEnabled('#play')&&await page.isEnabled('#probe'))
  assert.match(await page.textContent('#work'),/Playback bound/)
  const fitted=await save()
  const nativeFit=execFileSync('sdk/native/out/mole',[crossing,'--fit','--from',path('still.pr')])
  assert.deepEqual(nativeFit,fitted)
  writeFileSync(path('fitted.pr'),fitted)
  const approved=JSON.parse(execFileSync('sdk/native/out/mole',[crossing,'--inspect-playback','--from',path('fitted.pr')]))
  assert.equal(approved.work.outputBytes,150*150*4)
  assert.deepEqual(approved.request.viewport,{x:0,y:0,width:160,height:160})
  assert.equal(approved.request.sample,'0')
  assert.ok((await pixels()).equals(execFileSync('sdk/native/out/mole',[crossing,'--request',path('fitted.pr')])))
  console.log('Offline reader preserved the exact still and transferred the smaller playback view to native')
  const independent=(name,report,scan=false)=>{
    const file=path(name+'.json')
    writeFileSync(file,JSON.stringify(report))
    return JSON.parse(execFileSync('python3',['-B','sdk/independent/playback.py',
      path(name+'.pp'),file,...(scan?['--scan-poses']:[])],{stdio:'pipe'}))
  }
  const check=async(button='#probe')=>{
    await page.click(button)
    await page.waitForSelector('#download:visible',{timeout:330000})
    const download=page.waitForEvent('download')
    await page.click('#download')
    return JSON.parse(readFileSync(await (await download).path()))
  }
  await load('painting','qfp2.pp')
  await load('view','qfp2-1.resume')
  await page.click('#probe')
  await page.click('#cancel')
  assert.match(await page.textContent('#result'),/cancelled/)
  assert.ok(await page.isEnabled('#play'))
  await page.click('#timed')
  await page.click('#cancel')
  assert.match(await page.textContent('#result'),/cancelled/)
  for(const name of ['qfp1','qfp2','pn','lfd','lfb']){
    await load('painting',name+'.pp')
    await load('view',name+'-1.resume')
    const before=await pixels()
    const report=await check()
    assert.ok((await pixels()).equals(before))
    assert.equal(await page.inputValue('#sample'),'287')
    const result=await verifyProbe(path(name+'.pp'),report)
    assert.equal(result.samples,60)
    assert.equal(result.nativeChecks,60)
    if(name==='pn'){
      assert.equal(report.panorama.mode,'retained')
      const compare=work=>verifyProbe(path('pn.pp'),work,undefined,{replayDamage:true})
      await compare(report)
      const bad=structuredClone(report)
      bad.panorama.pixelsDrawn+=bad.panorama.pixelsDrawn===137*55*result.draws?-1:1
      await assert.rejects(compare(bad),/work differs on replay/)
      bad.panorama.pixelsDrawn=0
      await assert.rejects(compare(bad),/Invalid panorama work/)
      assert.throws(()=>independent(name,bad),/invalid panorama work/)
      await page.uncheck('#retain')
      const full=await check()
      assert.deepEqual(full.request,report.request)
      assert.deepEqual(full.panorama,{mode:'full',pixelsDrawn:137*55*result.draws})
      assert.deepEqual(full.rows.map(r=>r.rgbaCRC32),report.rows.map(r=>r.rgbaCRC32))
      await compare(full)
      await page.check('#retain')
      await page.evaluate(()=>{
        const canvas=document.querySelector('canvas')
        canvas.dispatchEvent(new Event('contextlost'))
        if(!document.getElementById('controls').disabled)throw Error('Playback still enabled')
        canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height)
        canvas.dispatchEvent(new Event('contextrestored'))
      })
      assert.ok((await pixels()).equals(before))
      console.log('Offline PN01 full and retained reports agreed through 60 samples and restoration')
    }else{
      const compare=r=>verifyProbe(path(name+'.pp'),r,undefined,{replayDamage:true})
      assert.equal(report.presentation.mode,'retained')
      await compare(report)
      const bad=structuredClone(report)
      bad.presentation.uploadCalls++
      await assert.rejects(compare(bad),/calls differ on replay/)
      bad.presentation.linearBytes=1
      await assert.rejects(compare(bad),/Invalid presentation work/)
      assert.throws(()=>independent(name,bad),/invalid presentation work/)
      await page.uncheck('#retain')
      const full=await check()
      assert.equal(full.presentation.mode,'full')
      assert.equal(full.presentation.uploadCalls,result.draws)
      assert.equal(full.presentation.uploadPixels,result.draws*137*55)
      assert.deepEqual(full.rows.map(r=>r.rgbaCRC32),report.rows.map(r=>r.rgbaCRC32))
      await compare(full)
      await page.check('#retain')
    }
    assert.deepEqual(independent(name,report),{
      format:report.format,witnesses:60,heldSamplesChecked:result.skipped})
    console.log(JSON.stringify(result))
    if(name!=='lfb'){
      // A short real-time run exercises the other formats at the u64 tail.
      await page.fill('#sample',String((1n<<64n)-12n))
      await page.click('form button')
      const tail=await check('#timed')
      const replay=await verifyProbe(path(name+'.pp'),tail,undefined,{replayDamage:true})
      assert.equal(independent(name,tail,true).witnesses,replay.nativeChecks)
      assert.equal(replay.samples,12)
      assert.equal(replay.draws+replay.held+replay.overdue,12)
      assert.ok(replay.nativeChecks>=1)
      if(name==='qfp1')assert.equal(replay.held,11)
    }
    if(name==='qfp1'){
      assert.equal(result.skipped,59)
      await assert.rejects(verifyProbe(path(name+'.pp'),{...report,rows:report.rows.slice(1)}),/Incomplete/)
      await assert.rejects(verifyProbe(path(name+'.pp'),report,'true'),/Native pixels/)
      const fault=structuredClone(report)
      fault.rows[0].wakeMs+=5
      await assert.rejects(verifyProbe(path(name+'.pp'),fault),/Invalid timing split/)
      fault.rows[0].wakeMs=report.rows[0].wakeMs
      fault.rows[43].rgbaCRC32^=1
      await assert.rejects(verifyProbe(path(name+'.pp'),fault),/Pixels at 330/)
      await assert.rejects(verifyProbe(path('pn.pp'),report),/incompatible/)
    }
    if(name==='lfb'){
      assert.ok(result.draws>1)
      const fault=structuredClone(report)
      fault.rows[1].events=[]
      await assert.rejects(verifyProbe(path('lfb.pp'),fault),/Events at 288/)
      const seconds=Number(process.env.PP_SECONDS??30)
      await page.selectOption('#seconds',String(seconds))
      const packed=await check('#timed')
      assert.equal(packed.version,4)
      const timed=unpackReport(packed)
      assert.equal(timed.seconds,seconds)
      assert.ok(Number.isInteger(timed.wakes.retries))
      const excessive={...timed,wakes:{...timed.wakes,retries:timed.wakes.timers+1}}
      await assert.rejects(verifyProbe(path('lfb.pp'),excessive),/Invalid wake/)
      await assert.rejects(verifyProbe(path('lfb.pp'),{...timed,wakes:{frames:0,timers:0}}),/Invalid wake/)
      await assert.rejects(verifyProbe(path('lfb.pp'),{...timed,seconds:3600}),/Unsupported measurement/)
      const measured=await verifyProbe(path('lfb.pp'),packed,undefined,{scan:seconds===30,replayDamage:true})
      assert.equal(measured.samples,seconds*timed.hz)
      assert.equal(measured.expiredBySubmit+measured.expiredAfterSubmit,measured.overdue)
      assert.ok((await page.textContent('#result')).includes(
        measured.expiredBySubmit+' by submission end, '+measured.expiredAfterSubmit+' after'))
      assert.ok(measured.nativeChecks>=2)
      assert.equal(measured.draws+measured.held+measured.overdue,measured.samples)
      assert.ok((await pixels()).equals(before))
      const audit=independent(name,packed,seconds===30)
      assert.equal(audit.witnesses,measured.nativeChecks)
      if(seconds===30){
        assert.equal(audit.heldSamplesChecked,measured.held)
        assert.equal(audit.expiredBySubmit,measured.expiredBySubmit)
        assert.equal(audit.expiredAfterSubmit,measured.expiredAfterSubmit)
        assert.deepEqual(audit.poses,measured.poses)
      }
      console.log('Timed playback',measured,audit)
      for(const [field,value,error] of [['offset',1,/Incorrect sample/],['next',0,/Incorrect wake/],
        ['rgbaCRC32',-1,/Pixels at/],['submitMs',-1,/Invalid elapsed/]]){
        const invalid=structuredClone(timed)
        invalid.rows[0][field]=value
        await assert.rejects(verifyProbe(path('lfb.pp'),invalid),error)
      }
      await load('view','lfb-18446744073709551615.pr')
      assert.equal((await verifyProbe(path('lfb.pp'),await check())).samples,1)
      assert.equal((await verifyProbe(path('lfb.pp'),await check('#timed'))).samples,1)
    }
  }
  assert.deepEqual(errors,[])
  console.log('Offline file playback matched 35 Wasm frames, ten request round trips, five mismatches, native resume and five edited camera transfers')
}
finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
