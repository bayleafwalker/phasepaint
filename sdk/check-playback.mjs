import {openEdition} from './request.mjs'
import {scanPoses} from './verify-probe.mjs'
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-play-'))
const path=name=>join(root,name)
const origin='https://playback.test/'
let browser
try{
  await build(root)
  fixtures(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  const errors=[]
  let requests=0,observe=false
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>{
    requests++
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body>'})
    if(observe&&url.pathname==='/playback-worker.mjs'){
      const hook="self.addEventListener('message',e=>{if(e.data.op==='attach')self.surface=e.data.value})"
      return route.fulfill({contentType:'text/javascript',body:readFileSync(path(url.pathname),'utf8')+'\n'+hook})
    }
    return route.fulfill({path:path(url.pathname)})
  })
  await page.goto(origin)
  await page.evaluate(async()=>{
    window.playback=(await import('./playback.mjs')).playback
    window.create=async(name,thread,request)=>{
      const canvas=document.createElement('canvas')
      document.body.replaceChildren(canvas)
      window.player=await playback(canvas,name+'.pp',{thread,request:new Uint8Array(request),
        limits:{maxPixels:65536},trace:512,onError:e=>{throw e}})
      return player.thread
    }
    window.capture=async()=>{
      const {record,pixels,events}=await player.snapshot({pixels:true})
      return [Array.from(record),btoa(String.fromCharCode(...pixels)),events]
    }
  })
  function compare(name,[record,pixels,events]){
    writeFileSync(path('view.pr'),Buffer.from(record))
    const {stdout,stderr,status}=spawnSync('sdk/native/out/mole',[path(name+'.pp'),'--request',path('view.pr')])
    assert.equal(status,0,stderr.toString())
    assert.ok(stdout.equals(Buffer.from(pixels,'base64')),name+' native pixels')
    assert.equal(stderr.toString(),events.map(e=>e+'\n').join(''))
  }
  const bytes=name=>Array.from(readFileSync(path(name)))
  const {checkPool}=await import('./check-playback-pool.mjs')
  await checkPool(page,compare)
  const {checkClock}=await import('./check-playback-clock.mjs')
  await checkClock(page,path,compare)
  for(const name of ['lfb','lfd','qfp1','qfp2','pn']){
    const initial=bytes(name+'-1.resume')
    const thread=await page.evaluate(args=>create(...args),[name,'auto',initial])
    assert.equal(thread,'worker')
    const count=requests
    for(const request of [initial,bytes(name+'-18446744073709551615.pr'),bytes(name+'-288.pr')]){
      const shot=await page.evaluate(async r=>{
        await player.set(new Uint8Array(r))
        return capture()
      },request)
      assert.deepEqual(shot[0],request)
      compare(name,shot)
    }
    await assert.rejects(page.evaluate(()=>player.set({outputWidth:3440,outputHeight:1440})))
    assert.deepEqual((await page.evaluate(()=>capture()))[0],bytes(name+'-288.pr'))
    const zoom=await page.evaluate(async()=>{
      await player.set({sample:310n,viewport:{x:1,y:1,width:20,height:12},outputWidth:57,outputHeight:35})
      return capture()
    })
    compare(name,zoom)
    assert.equal(requests,count)
    await page.evaluate(()=>player.close())
    await assert.rejects(page.evaluate(()=>player.play()),/closed/)
    console.log(name,'worker matched native playback')
  }
  for(const thread of ['main','worker']){
    const size=readFileSync(path('north-mole.tk')).length
    const shots=await page.evaluate(async({thread,size})=>{
      const canvas=document.createElement('canvas')
      const options={thread,take:'./north-mole.tk',limits:{maxPixels:4608}}
      const open=extra=>playback(canvas,'./north-mole.pp',{...options,...extra})
      for(const invalid of [{maxTakeBytes:size-1},{request:{}},{timeUs:-1}]){
        const rejected=await open(invalid).then(v=>{v.close();return false},()=>true)
        if(!rejected)throw Error('Invalid timed request accepted')
      }
      window.player=await open({maxTakeBytes:size})
      try{
        const out=[]
        for(const us of [0,4000000,8000000,12000000,16000000,3999999]){
          await player.seekTime(us)
          out.push(await capture())
        }
        const edits=await Promise.all(Array.from({length:120},(_,i)=>player.previewTime(i*100000)))
        if(edits.at(-1).timeUs!==11900000n)throw Error('Preview stopped before the last edit')
        if(thread==='worker'&&edits.slice(1,-1).some(Boolean))throw Error('Preview queue retained obsolete edits')
        out.push(await capture())
        return out
      }finally{player.close()}
    },{thread,size})
    for(const [i,[record,pixels,events]] of shots.entries()){
      compare('north-mole',[record,pixels,events])
      const us=[0,4000000,8000000,12000000,16000000,3999999,11900000][i]
      const reference=spawnSync('sdk/native/out/mole',[path('north-mole.pp'),'--take',path('north-mole.tk'),String(us)])
      assert.equal(reference.status,0)
      assert.ok(reference.stdout.equals(Buffer.from(pixels,'base64')))
      assert.equal(reference.stderr.toString(),events.map(e=>e+'\n').join(''))
    }
  }
  console.log('URL take limits, exact cues and coalesced timed previews matched native playback')
  const first=bytes('lfb-1.resume')
  for(const thread of ['main','worker']){
    await page.evaluate(args=>create(...args),['lfb',thread,first])
    const count=requests
    const [before,after,paused]=await page.evaluate(async()=>{
      await player.play()
      const hide=hidden=>{
        Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
        document.dispatchEvent(new Event('visibilitychange'))
      }
      hide(true)
      const before=await player.snapshot()
      await new Promise(resolve=>setTimeout(resolve,200))
      const after=await player.snapshot()
      hide(false)
      await new Promise(resolve=>setTimeout(resolve,200))
      const paused=await player.pause()
      delete document.hidden
      return [before,after,paused]
    })
    assert.ok(before.hidden&&!before.running&&before.playing)
    assert.deepEqual(before,after)
    assert.ok(!paused.playing&&!paused.running&&paused.draws>before.draws)
    compare('lfb',await page.evaluate(()=>capture()))
    await page.evaluate(async()=>{
      await player.set({sample:18446744073709551615n})
      if((await player.play()).running)throw Error('Played past maximum')
      player.close()
    })
    assert.equal(requests,count)
  }
  // Reject the media before consuming the host canvas. Simulate a host
  // where policy disallows constructing workers, then release on abort.
  const fallback=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    try{
      await playback(canvas,'lfb.pp',{thread:'worker',work:{outputBytes:1}})
      throw Error('Over-budget view accepted')
    }catch(error){if(error.code!=='PP_WORK_LIMIT')throw error}
    const original=window.Worker
    window.Worker=class{constructor(){throw Error('Unavailable')}}
    const lifetime=new AbortController()
    try{
      const view=await playback(canvas,'lfb.pp',{signal:lifetime.signal})
      lifetime.abort()
      try{await view.snapshot();throw Error('Still open')}
      catch(e){if(!e.message.includes('closed'))throw e}
      return view.thread
    }finally{window.Worker=original}
  })
  assert.equal(fallback,'main')
  console.log('Visibility suspension, maximum sample, preflight, abort and fallback passed')
  // Observe only the transferred surface, without commands in the
  // player protocol that could simulate a loss in production.
  observe=true
  const created=page.waitForEvent('worker')
  await page.evaluate(r=>create('lfb','worker',r),first)
  const worker=await created
  await worker.evaluate(()=>{
    surface.dispatchEvent(new Event('contextlost',{cancelable:true}))
    surface.getContext('2d').clearRect(0,0,surface.width,surface.height)
  })
  await assert.rejects(page.evaluate(()=>player.snapshot()),/Canvas unavailable/)
  const pending=await page.evaluate(()=>player.set({sample:310n,outputWidth:57,outputHeight:35}))
  assert.equal(pending.lost,true)
  await worker.evaluate(()=>surface.dispatchEvent(new Event('contextrestored')))
  compare('lfb',await page.evaluate(()=>capture()))
  await page.evaluate(()=>player.close())
  observe=false
  const asyncFallback=await page.evaluate(async()=>{
    const original=window.Worker
    window.Worker=class{
      constructor(){queueMicrotask(()=>this.onerror({message:'Module unavailable',preventDefault(){}}))}
      terminate(){}
      postMessage(){throw Error('Media sent to an unready worker')}
    }
    try{
      const data=new Uint8Array(await (await fetch('lfb.pp')).arrayBuffer())
      const view=await playback(document.createElement('canvas'),data)
      view.close()
      return view.thread
    }finally{window.Worker=original}
  })
  assert.equal(asyncFallback,'main')
  console.log('Worker context restoration and asynchronous module fallback passed')
  if(process.argv.includes('--bench')){
    const scene=await openEdition(readFileSync(path('lfb.pp')),{life:readFileSync(path('life.wasm'))})
    const view=await scene.createRenderer(),q=scene.restore(Uint8Array.from(first))
    const threads=process.argv.includes('--reverse')?['worker','main']:['main','worker']
    for(const duration of [0,110]){
      const {shots,blocked,setupMs}=await page.evaluate(async({threads,first,duration})=>{
        const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
        const players=[]
        document.body.replaceChildren()
        for(const thread of threads){
          const canvas=document.createElement('canvas')
          document.body.appendChild(canvas)
          players.push(await playback(canvas,'lfb.pp',{thread,request:new Uint8Array(first),
            limits:{maxPixels:65536},trace:512}))
        }
        const blocked=[]
        const start=performance.now()
        await Promise.all(players.map(p=>p.play()))
        const setupMs=performance.now()-start
        if(duration)for(let i=0;i<72;i++){
          const target=start+79+413*i
          await sleep(Math.max(0,target-performance.now()))
          const now=performance.now()
          if(now>=target+duration)continue
          while(performance.now()<target+duration){}
          blocked.push([performance.timeOrigin+now,performance.timeOrigin+performance.now()])
        }
        await sleep(Math.max(0,start+30000-performance.now()))
        await Promise.all(players.map(p=>p.pause()))
        const shots=[]
        for(const p of players){
          window.player=p
          const {samples,times,draws}=await p.snapshot()
          shots.push({thread:p.thread,samples,times,draws,shot:await capture()})
          p.close()
        }
        return {shots,blocked,setupMs}
      },{threads,first,duration})
      for(const {thread,samples,times,draws,shot} of shots){
        assert.equal(samples.length,draws)
        assert.equal(times.length,draws)
        const rows=samples.map(t=>Number(t-q.sample)).filter(offset=>offset<4320)
          .map(offset=>({offset,next:offset+1}))
        const poses=scanPoses(view,q,{samples:4320,rows})
        assert.equal(poses.runs,361)
        // Exclude the two boundary milliseconds for clock quantisation.
        const inside=times.filter(t=>blocked.some(([a,b])=>t>a+1&&t<b-1)).length
        if(thread==='main')assert.equal(inside,0)
        console.log({thread,duration,setupMs,stalls:blocked.length,inside,submissions:rows.length,...poses})
        compare('lfb',shot)
      }
    }
    view.close()
    scene.close()
  }
  await page.goto(origin+'take.html')
  await page.waitForSelector('#toggle:enabled')
  const loaded=requests
  for(const second of [12,16,4,0]){
    await page.click('[data-at="'+second+'"]')
    await page.waitForFunction(t=>document.querySelector('output').textContent.endsWith(t+'.000 s'),second)
  }
  await page.click('#toggle')
  await page.waitForFunction(()=>document.querySelector('output').textContent==='Playing')
  await page.click('#toggle')
  await page.waitForFunction(()=>document.querySelector('output').textContent.startsWith('Paused'))
  assert.equal(requests,loaded)
  assert.deepEqual(errors,[])
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
