import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {build} from './build.mjs'

const root=mkdtempSync(join(tmpdir(),'phasepaint-sdk-'))
await build(root)
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const origin='https://embed.test/'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    const file=url.pathname.slice(1)||'index.html'
    return route.fulfill({path:join(root,file)})
  })
  await page.goto(origin+'fjord.html')
  await page.waitForSelector('phase-paint canvas',{timeout:5000})
  const fjord=page.locator('canvas')
  const pn=join(root,'fjord.pp')
  assert.equal(spawnSync('sdk/native/out/mole',[pn,'0']).status,2)
  await page.evaluate(async()=>{
    const {open}=await import('./core.mjs')
    const scene=await open(new Uint8Array(await (await fetch('./fjord.pp')).arrayBuffer()))
    window.pn=await scene.createRenderer()
  })
  await page.evaluate(async()=>{
    const {openEdition}=await import('./request.mjs')
    const bytes=async file=>new Uint8Array(await (await fetch(file)).arrayBuffer())
    const life=await bytes('./life.wasm'),indexed=await bytes('./pack.wasm')
    window.editions={}
    for(const id of ['fjord','north-mole','light']){
      const scene=await openEdition(await bytes('./'+id+'.pp'),{life,indexed,limits:id==='light'?{maxPixels:127*69}:{}})
      editions[id]={scene,renderer:await scene.createRenderer()}
    }
  })
  for(const id of ['north-mole','light']){
    const uploads=await page.evaluate(async id=>{
      const {open}=await import('./core.mjs')
      const bytes=async file=>new Uint8Array(await (await fetch(file)).arrayBuffer())
      const life=await bytes('./life.wasm'),indexed=await bytes('./pack.wasm'),data=await bytes('./'+id+'.pp')
      const scene=await open(data,{life,indexed,patches:'view',limits:{maxPixels:6000}})
      const canvas=document.createElement('canvas')
      canvas.width=113;canvas.height=37
      const ctx=canvas.getContext('2d',{alpha:false}),put=ctx.putImageData.bind(ctx)
      let full=0,partial=0,fail=true,submitted=0,possible=0
      ctx.putImageData=(...args)=>{
        if(fail)throw Error('interrupted upload')
        if(args.length===3)full++
        else partial++
        submitted+=args.length===3?canvas.width*canvas.height:args[5]*args[6]
        put(...args)
      }
      const r=await scene.createRenderer({canvas})
      try{r.patch();throw Error('missed upload failure')}
      catch(e){if(e.message!=='interrupted upload')throw e}
      fail=false
      for(let i=0;i<80;i++){
        if(i===40){canvas.width=79;canvas.height=55}
        possible+=canvas.width*canvas.height
        const q={sample:i*13}
        const startPixels=submitted,startCalls=full+partial
        const {rgba,uploadPixels,uploadCalls}=i%2?r.patch(q):r.updateView(q)
        if(uploadPixels!==submitted-startPixels||uploadCalls!==full+partial-startCalls)
          throw Error('Reported work differs from Canvas writes')
        const actual=ctx.getImageData(0,0,canvas.width,canvas.height).data
        if(!actual.every((v,j)=>v===rgba[j]))throw Error('Partial presentation mismatch')
        const before=full+partial
        r.patch(q)
        if(full+partial!==before)throw Error('Redundant upload')
      }
      r.close();scene.close()
      return {full,partial,submitted,possible}
    },id)
    assert.ok(uploads.full>=2&&uploads.partial>0&&uploads.submitted<uploads.possible)
    console.log(id,'Projected canvas uploads across 80 views and 80 repeats',uploads)
  }
  await page.evaluate(async()=>{
    const {openEdition}=await import('./request.mjs')
    const bytes=async file=>new Uint8Array(await (await fetch(file)).arrayBuffer())
    const life=await bytes('./life.wasm')
    const scene=await openEdition(await bytes('./north-mole.pp'),{
      life,patches:'view',limits:{maxPixels:3440*1440}})
    const canvas=document.createElement('canvas')
    canvas.width=3440
    canvas.height=1440
    window.zoom={canvas,scene,r:await scene.createRenderer({canvas})}
  })
  await page.context().setOffline(true)
  for(const [sample,x,width] of [[0n,1,81],[288n,3,81],[331n,3,73],[2n**64n-1n,5,73]]){
    const {record,digest}=await page.evaluate(async({sample,x,width})=>{
      const {r,canvas,scene}=zoom
      const q={sample,viewport:{x,y:5,width,height:39},outputWidth:3440,outputHeight:1440}
      r.patch(q)
      const image=canvas.getContext('2d').getImageData(0,0,3440,1440)
      const hash=await crypto.subtle.digest('SHA-256',image.data)
      return {record:Array.from(scene.save(q)),digest:Array.from(new Uint8Array(hash))}
    },{sample,x,width})
    const path=join(root,'zoom.pr')
    writeFileSync(path,Buffer.from(record))
    const result=spawnSync('sdk/native/out/check-request',[join(root,'north-mole.pp'),path],{maxBuffer:24*1024*1024})
    assert.equal(result.status,0,result.stderr.toString())
    assert.equal(result.stdout.length,record.length+3440*1440*4)
    assert.deepEqual(createHash('sha256').update(result.stdout.subarray(record.length)).digest(),Buffer.from(digest))
  }
  await page.evaluate(()=>{zoom.r.close();zoom.scene.close();delete window.zoom})
  console.log('Four offline 3440 × 1440 canvas readbacks matched native across camera changes')
  const records=[]
  for(const [id,q] of [
    ['light',{sample:18446744073709551615n,viewport:{x:421,y:102,width:703,height:355},
      outputWidth:127,outputHeight:69}],
    ['fjord',{sample:331n,viewport:{x:23920,y:18360,width:10240,height:5600},
      outputWidth:128,outputHeight:70,phases:{tide:[7,8]}}],
    ['north-mole',{sample:18446744073709551613n,phases:{turn:[1,3]}}],
    ['north-mole',{sample:287n,phases:{turn:[2,5]}}],
    ['north-mole',{sample:287n,phases:{swell:[1,3]},viewport:{x:2,y:3,width:45,height:23},
      outputWidth:17,outputHeight:9}]]){
    const saved=await page.evaluate(([id,q])=>Array.from(editions[id].scene.save(q)),[id,q])
    const path=join(root,'moment.pr')
    writeFileSync(path,Buffer.from(saved))
    const result=spawnSync('sdk/native/out/check-request',[join(root,id+'.pp'),path])
    assert.equal(result.status,0,result.stderr.toString())
    const restored=Array.from(result.stdout.subarray(0,saved.length))
    const [image,events]=await page.evaluate(([id,bytes])=>{
      const {renderer,scene}=editions[id]
      const req=scene.restore(new Uint8Array(bytes))
      const delta=flag=>(renderer.nextChange(req,flag)??req.sample)-req.sample
      return [btoa(String.fromCharCode(...renderer.draw(req))),
        [delta(true)+' '+delta(false),...renderer.events(req)].join('\n')]
    },[id,restored])
    assert.deepEqual(restored,saved)
    const file='view-'+records.length+'.pr'
    writeFileSync(join(root,file),Buffer.from(saved))
    records.push({id,file,saved,image,sample:q.sample})
    assert.ok(result.stdout.subarray(saved.length).equals(Buffer.from(image,'base64')))
    assert.equal(result.stderr.toString().trim(),events)
  }
  console.log('Offline browser and native PR01 pixels, events and both deadlines agree')
  for(const [sample,x,y,width,height,outputWidth,outputHeight] of [
    ['0',0,0,68800,28800,344,144],
    ['18446744073709551615',42240,18360,2064,5760,86,240],
    ['331',23920,18360,10240,5600,256,140]]){
    const req={sample,viewport:{x,y,width,height},outputWidth,outputHeight}
    const expected=await page.evaluate(q=>{
      const pixels=window.pn.draw({...q,sample:BigInt(q.sample)})
      let raw=''
      for(let i=0;i<pixels.length;i+=8192)raw+=String.fromCharCode(...pixels.subarray(i,i+8192))
      return btoa(raw)
    },req)
    const native=spawnSync('sdk/native/out/mole',[pn,sample,...[x,y,width,height,outputWidth,outputHeight].map(String)])
    assert.equal(native.status,0,native.stderr.toString())
    assert(native.stdout.equals(Buffer.from(expected,'base64')),'PN01 cross-host mismatch at '+sample)
  }
  await page.context().setOffline(false)
  const embed=await browser.newPage({reducedMotion:'reduce'})
  await embed.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<script type="module" src="./element.mjs"></script><body></body>'})
    return route.fulfill({path:join(root,url.pathname)})
  })
  await embed.goto(origin)
  writeFileSync(join(root,'large.pr'),Buffer.alloc(3633))
  const mount=(id,file,updates='auto',serial=false)=>embed.evaluate(async([id,file,updates,serial])=>{
    const el=document.createElement('phase-paint')
    el.style.display='block'
    el.setAttribute('src',id+'.pp')
    el.setAttribute('updates',updates)
    if(id==='crossing'||id==='grid')el.setAttribute('bounded-playback','')
    if(id==='grid')el.setAttribute('quality','auto')
    if(file)el.setAttribute('view-src',file)
    else el.setAttribute('portable','')
    if(id==='base')el.setAttribute('detail-src','north-mole.pp')
    if(!serial&&(id==='fjord'||id==='budget'))el.setAttribute('workers','2')
    const result=new Promise(resolve=>{
      el.addEventListener('error',e=>resolve(e.detail.message),{once:true})
      el.addEventListener('viewready',()=>{
        const c=el.querySelector('canvas')
        const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        resolve({saved:Array.from(el.saveView()),image:btoa(String.fromCharCode(...rgba))})
      },{once:true})
    })
    document.body.replaceChildren(el)
    return result
  },[id,file,updates,serial])
  for(const {id,file,saved,image,sample} of records){
    assert.deepEqual(await mount(id,file),{saved,image})
    if(sample===18446744073709551613n){
      await embed.context().setOffline(true)
      await embed.getByText('Play').click()
      await embed.getByText('End').waitFor({timeout:3000})
      const resume=await embed.evaluate(()=>Array.from(document.querySelector('phase-paint').saveView()))
      const expected=await page.evaluate(bytes=>{
        const {scene}=editions['north-mole']
        return Array.from(scene.save({...scene.restore(Uint8Array.from(bytes)),sample:(1n<<64n)-1n}))
      },saved)
      assert.deepEqual(resume,expected)
      await embed.context().setOffline(false)
    }
  }
  await mount('fjord',records[1].file,'auto',true)
  await embed.context().setOffline(true)
  const serial=await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const ctx=el.querySelector('canvas').getContext('2d')
    const put=ctx.putImageData.bind(ctx),uploads=[]
    ctx.putImageData=(...args)=>{uploads.push(args.slice(3));put(...args)}
    const result=[]
    for(const sample of [0,1,1,8,2]){
      uploads.length=0
      await el.setView({sample:BigInt(sample),viewport:{x:0,y:0,width:68800,height:28800},
        outputWidth:127,outputHeight:69,phases:{}})
      const data=ctx.getImageData(0,0,127,69).data
      result.push({sample,uploads:uploads.slice(),image:btoa(String.fromCharCode(...data))})
    }
    return result
  })
  assert.equal(serial[2].uploads.length,0)
  assert.ok(serial.some(row=>row.uploads.some(box=>box.length===4)))
  for(const {sample,image} of serial){
    const result=spawnSync('sdk/native/out/mole',[pn,String(sample),'0','0','68800','28800','127','69'])
    assert.equal(result.status,0)
    assert.ok(result.stdout.equals(Buffer.from(image,'base64')))
  }
  await embed.context().setOffline(false)
  console.log('Offline PN01 element matched native through repeated and reversed seeks')
  // Exercise the element's adaptive dispatch with the network disconnected.
  await mount('light',records[0].file)
  await embed.context().setOffline(true)
  const adaptive=await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const canvas=el.querySelector('canvas'),ctx=canvas.getContext('2d')
    const put=ctx.putImageData.bind(ctx)
    let uploads=0
    ctx.putImageData=(...args)=>{uploads++;put(...args)}
    const modes=[]
    el.setAttribute('stats','')
    el.addEventListener('framesubmit',e=>modes.push(e.detail.updateMode))
    const result=[]
    for(const x of [697,698,699,700,700]){
      const before=uploads
      await el.setView({sample:617n,viewport:{x,y:303,width:81,height:39},outputWidth:127,outputHeight:69})
      const image=ctx.getImageData(0,0,127,69).data
      result.push({uploads:uploads-before,mode:modes.at(-1),image:btoa(String.fromCharCode(...image))})
    }
    return result
  })
  assert.ok(adaptive.slice(1,4).some(v=>v.mode==='draw'&&v.uploads===1))
  assert.equal(adaptive[4].mode,'patch')
  assert.equal(adaptive[4].uploads,0)
  for(const [i,row] of adaptive.entries()){
    const x=697+Math.min(i,3)
    const result=spawnSync('sdk/native/out/mole',[join(root,'light.pp'),'617',String(x),'303','81','39','127','69'])
    assert.equal(result.status,0)
    assert.ok(result.stdout.equals(Buffer.from(row.image,'base64')))
  }
  await embed.context().setOffline(false)
  console.log('Offline indexed pan matched native and resumed patching without a redundant upload')
  // Jump across the u64 range with the network disconnected. Preserve
  // holds and camera, and compare each new PR01 with a fresh native process.
  for(const {id,file,saved} of records){
    await mount(id,file)
    await embed.context().setOffline(true)
    const views=await embed.evaluate(async()=>{
      const el=document.querySelector('phase-paint')
      const canvas=el.querySelector('canvas')
      el.pause()
      const views=[]
      for(const sample of [0n,2n**64n-1n,300n,287n]){
        const before=el.saveView()
        const superseded=el.seek(12).catch(error=>error.name)
        const done=el.seek(sample)
        const pending=el.saveView()
        if(!before.every((v,i)=>pending[i]===v))throw Error('Premature export')
        if(await superseded!=='AbortError'||await done!==sample)throw Error('Seek ordering')
        if(el.querySelector('button').disabled!==(sample===2n**64n-1n))throw Error('End state')
        const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
        views.push([Array.from(el.saveView()),btoa(String.fromCharCode(...image.data))])
      }
      for(const value of [-1,1.1,Number.MAX_SAFE_INTEGER+1,'1',2n**64n]){
        if(await el.seek(value).catch(e=>e.name)!=='RangeError')throw Error('Invalid sample accepted')
      }
      el.play()
      if(el.querySelector('button').textContent!=='Pause')throw Error('Play failed')
      el.pause()
      const abort=el.seek(9).catch(e=>e.name)
      el.remove()
      if(await abort!=='AbortError')throw Error('Seek survived removal')
      return views
    })
    for(const [i,[bytes,rgba]] of views.entries()){
      const sample=[0n,2n**64n-1n,300n,287n][i]
      const expected=await page.evaluate(([id,saved,sample])=>{
        const {scene}=editions[id]
        return Array.from(scene.save({...scene.restore(Uint8Array.from(saved)),sample}))
      },[id,saved,sample])
      assert.deepEqual(bytes,expected)
      const path=join(root,'seek.pr')
      writeFileSync(path,Buffer.from(bytes))
      const native=spawnSync('sdk/native/out/mole',[join(root,id+'.pp'),'--request',path])
      assert.equal(native.status,0,native.stderr.toString())
      assert.ok(native.stdout.equals(Buffer.from(rgba,'base64')),id+' seek mismatch')
    }
    await embed.context().setOffline(false)
  }
  console.log('20 offline element seeks matched native with retained cameras and clock holds')
  // Reframe a resident painting. A decoder must not need the URL again.
  for(const [id,index,phases] of [['light',0,{}],['fjord',1,{boat:[2,7]}],
      ['north-mole',2,{turn:[2,5]}],['north-mole',null,{swell:[4,6]}]]){
    const mounted=await mount(id,index===null?null:records[index].file)
    const other=records[id==='light'?1:0].saved
    const request={sample:2n**63n+7n,viewport:{x:1,y:2,width:61,height:29},
      outputWidth:31,outputHeight:19,phases}
    if(id==='fjord')Object.assign(request.viewport,{x:23920,y:18360,width:10240,height:5600})
    const encoded=await page.evaluate(([id,q])=>Array.from(editions[id].scene.save(q)),[id,request])
    await embed.context().setOffline(true)
    const results=await embed.evaluate(async({mounted,request,other})=>{
      const el=document.querySelector('phase-paint'),canvas=el.querySelector('canvas')
      function snapshot(){
        if(canvas!==el.querySelector('canvas'))throw Error('Replaced canvas')
        const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
        return {saved:Array.from(el.saveView()),image:btoa(String.fromCharCode(...image.data))}
      }
      const before=snapshot()
      const planned=el.preflightView(request,{outputBytes:31*19*4})
      const first=el.setView(request)
      try{
        el.preflightView(request,{outputBytes:31*19*4-1})
        throw Error('Over-budget view passed')
      }catch(e){if(e.name!=='RangeError')throw e}
      if(JSON.stringify(snapshot())!==JSON.stringify(before))throw Error('Preflight changed playback')
      request.viewport.x=0
      if(await first!==request.sample)throw Error('View sample changed')
      const a=snapshot()
      const current=el.inspectView()
      if(JSON.stringify(planned)!==JSON.stringify(current.work))throw Error('Work changed after seek')
      if(current.work.outputBytes!==31*19*4||
        current.work.scope!==(current.format==='PN01'?'request':'scene'))throw Error('Incorrect work bounds')
      if(current.request.sample!==request.sample)throw Error('Incorrect snapshot')
      if(current.format==='PN01'){
        const pending=el.setView(current.request).catch(e=>e.name)
        const update=el.setPhases({tide:[7,8]})
        if(await pending!=='AbortError'||await update!==request.sample)throw Error('Pending view lost')
        const {request:q,events}=el.inspectView()
        if(events.length||q.phases.boat[1]!==7||q.phases.tide[0]!==7)throw Error('Worker lost a clock')
        await el.setPhases({tide:null})
      }
      if(current.format.startsWith('QFP')){
        if(current.clocks.length||current.events.length||
          await el.setPhases({turn:[0,1]}).catch(e=>e.name)!=='RangeError')throw Error('Unexpected indexed controls')
      }
      const broken=el.saveView()
      broken[4]^=1
      for(const invalid of [broken,Uint8Array.from(other)]){
        if(await el.restoreView(invalid).catch(e=>e.name)!=='RangeError')throw Error('Accepted invalid view')
      }
      const b=snapshot()
      const old=Uint8Array.from(mounted.saved)
      const pending=el.restoreView(old)
      old.fill(0)
      await pending
      return [a,b,snapshot()]
    },{mounted,request,other})
    assert.deepEqual(results[0].saved,encoded)
    assert.deepEqual(results[1],results[0])
    assert.deepEqual(results[2],mounted)
    const path=join(root,'restore.pr')
    writeFileSync(path,Buffer.from(encoded))
    const result=spawnSync('sdk/native/out/mole',[join(root,id+'.pp'),'--request',path])
    assert.equal(result.status,0,result.stderr.toString())
    assert.ok(result.stdout.equals(Buffer.from(results[0].image,'base64')),id+' restored pixels')
    await embed.context().setOffline(false)
  }
  console.log('Offline camera, output and phase changes round-tripped on the resident canvas')
  // This small scene fits at authored size but exceeds the aggregate
  // write limit when enlarged. Refusal must not cancel a valid queued seek.
  writeFileSync(join(root,'budget.pp'),'PN01'+JSON.stringify([
    'Budget',64,64,24,[],[[1,1,0,0,255,-1,0]],
    [[-1,0,[0,0],Array(65).fill([0,0,0,0,64,64])]],null,[]]))
  // 66 destination passes including the clear. Straddle the 320M ceiling.
  const budget=await mount('budget')
  for(const w of [3367,3368]){
    const native=spawnSync('sdk/native/out/mole',[join(root,'budget.pp'),'--inspect','--view',
      '0','0','64','64',String(w),'1440'])
    const browser=await embed.evaluate(width=>{
      try{return document.querySelector('phase-paint').preflightView({outputWidth:width,outputHeight:1440})}
      catch(e){return e.message}
    },w)
    if(w*1440*66<=320000000){
      assert.equal(native.status,0)
      assert.equal(browser.writes,w*1440*66)
      assert.deepEqual(JSON.parse(native.stdout).work,browser)
    }else{
      assert.equal(native.status,2)
      assert.equal(native.stdout.length,0)
      assert.equal(browser,'PN01 draw budget exceeded')
    }
  }
  assert.ok(budget.saved)
  assert.deepEqual(await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const valid=el.seek(513)
    const error=await el.setView({outputWidth:3440,outputHeight:1440}).catch(e=>e.message)
    const canvas=el.querySelector('canvas')
    return [error,await valid,canvas.width,canvas.height]
  }),['PN01 draw budget exceeded',513n,64,64])
  // Current sample fits. Releasing a held group would eventually break
  // the draw budget. Keep the last accepted seek and its original holds.
  writeFileSync(join(root,'crossing.pp'),'PN01'+JSON.stringify([
    'Crossing',128,128,24,[['move',17]],[[1,1,0,0,255,-1,0]],
    [[0,0,[64,0,0,0],Array(12800).fill([0,0,0,0,64,64])]],null,[]]))
  writeFileSync(join(root,'grid.pp'),'PN01'+JSON.stringify([
    'Grid',160,160,24,[['move',17]],[[1,1,0,0,255,-1,0]],
    [[0,0,[160,0,0,0],Array(12800).fill([0,0,0,0,160,160])]],null,[]]))
  assert.ok((await mount('grid')).saved)
  assert.deepEqual(await embed.evaluate(()=>{
    const {outputWidth,outputHeight}=document.querySelector('phase-paint').inspectView().request
    return [outputWidth,outputHeight]
  }),[120,120])
  assert.ok((await mount('crossing')).saved)
  await embed.context().setOffline(true)
  assert.deepEqual(await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const q={viewport:{width:64,height:64},outputWidth:160,outputHeight:160}
    const one=el.preflightView(q)
    const error=await el.setView(q).catch(e=>e.message)
    const held={...q,phases:{move:[0,1]}}
    const bound=el.preflightPlayback(held)
    await el.setView(held)
    const valid=el.seek(8)
    const release=await el.setPhases({move:null}).catch(e=>e.message)
    return [one.writes,error,bound.writes,release,await valid,el.inspectView().request.phases.move]
  }),[25600,'PN01 draw budget exceeded',25600,'PN01 draw budget exceeded',8n,[0,1]])
  await embed.context().setOffline(false)
  console.log('Offline playback admission caught a future crossing before releasing a held clock')
  await mount('north-mole','view-4.pr')
  assert.match(await embed.evaluate(async()=>document.querySelector('phase-paint')
    .setView({outputWidth:17,outputHeight:10}).catch(e=>e.message)),/resident pixel budget/)
  await embed.context().setOffline(true)
  const controls=await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const original=el.inspectView()
    const pair=[2n,5n]
    const first=el.setPhases({turn:pair}).catch(e=>e.name)
    pair[0]=4n
    const next=el.setPhases({swell:[4,6]})
    for(const bad of [{unknown:null},{turn:[1,1]},[],null]){
      if(await el.setPhases(bad).catch(e=>e.name)!=='RangeError')throw Error('Invalid clock edit accepted')
    }
    const result=[await first,await next]
    const snapshot=el.inspectView()
    const copy=el.inspectView()
    copy.request.phases.turn[0]=0
    copy.request.viewport.x=0
    copy.events.length=0
    const still=el.inspectView()
    const canvas=el.querySelector('canvas')
    const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    const record=Array.from(el.saveView())
    await el.setPhases({turn:null})
    const released=el.inspectView()
    await el.seek(288)
    const start=el.inspectView()
    await el.seek(300)
    const end=el.inspectView()
    const queued=el.seek(287).catch(e=>e.name)
    const update=el.setPhases({swell:null})
    if(await queued!=='AbortError'||await update!==287n)throw Error('Pending sample lost')
    el.play()
    const samples=[]
    for(let i=0;i<6;i++)samples.push(await el.setPhases({swell:[i,7]}))
    el.pause()
    return {original,result,snapshot,still,released,start,end,record,
      image:btoa(String.fromCharCode(...image.data)),samples}
  })
  assert.deepEqual(controls.original.clocks,['turn','swell'])
  assert.deepEqual(controls.result,['AbortError',287n])
  assert.deepEqual(controls.snapshot,controls.still)
  assert.deepEqual(controls.snapshot.request.phases,{turn:[2,5],swell:[4,6]})
  assert.deepEqual(controls.snapshot.request.viewport,controls.original.request.viewport)
  assert.equal(controls.snapshot.nextChange,null)
  assert.equal(controls.snapshot.nextVisualChange,null)
  assert.deepEqual(controls.snapshot.events,['passing-light'])
  assert.deepEqual(controls.released.request.phases,{swell:[4,6]})
  assert.equal(controls.released.nextChange,288n)
  assert.deepEqual(controls.released.events,[])
  assert.deepEqual(controls.start.events,['passing-light'])
  assert.deepEqual(controls.end.events,[])
  assert.ok(controls.samples.at(-1)>controls.samples[0],'Clock edits froze playback')
  const moment=join(root,'holds.pr')
  writeFileSync(moment,Buffer.from(controls.record))
  const held=spawnSync('sdk/native/out/mole',[join(root,'north-mole.pp'),'--request',moment])
  assert.equal(held.status,0)
  assert.equal(held.stderr.toString(),'passing-light\n')
  assert.ok(held.stdout.equals(Buffer.from(controls.image,'base64')))
  await embed.context().setOffline(false)
  console.log('Offline clock edits, event boundaries and held pixels matched native replay')
  assert.match(await mount('north-mole','view-0.pr'),/incompatible/)
  assert.match(await mount('north-mole','large.pr'),/Oversized/)
  assert.match(await mount('north-mole',null,'invalid'),/updates/)
  const fresh=await mount('north-mole')
  const recovered=await embed.evaluate(async()=>{
    const el=document.querySelector('phase-paint'),canvas=el.querySelector('canvas')
    canvas.width=canvas.width
    await new Promise(resolve=>{
      el.addEventListener('viewready',resolve,{once:true})
      canvas.dispatchEvent(new Event('contextrestored'))
    })
    return btoa(String.fromCharCode(...canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data))
  })
  assert.equal(recovered,fresh.image)
  assert.deepEqual(await mount('north-mole',null,'full'),fresh)
  assert.equal(Buffer.from(fresh.saved).readBigUInt64LE(12),0n)
  // Move an actual playing view from the element into a fresh native
  // process, including the clock that is held through the transition.
  const cropped=records.at(-1)
  await mount(cropped.id,cropped.file)
  await embed.context().setOffline(true)
  await embed.getByText('Play').click()
  await embed.waitForFunction(()=>new DataView(document.querySelector('phase-paint').saveView().buffer)
    .getBigUint64(12,true)>300n,null,{timeout:4000})
  await embed.getByText('Pause').click()
  const capture=()=>embed.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    const el=document.querySelector('phase-paint'),c=el.querySelector('canvas')
    resolve({saved:Array.from(el.saveView()),
      image:btoa(String.fromCharCode(...c.getContext('2d').getImageData(0,0,c.width,c.height).data))})
  })))
  const compareNative=({saved,image},id)=>{
    const view=join(root,'resume.pr')
    writeFileSync(view,Buffer.from(saved))
    const result=spawnSync('sdk/native/out/mole',[join(root,id+'.pp'),'--request',view])
    assert.equal(result.status,0,result.stderr.toString())
    assert.deepEqual(result.stdout,Buffer.from(image,'base64'))
  }
  const moving=await capture()
  compareNative(moving,cropped.id)
  assert.deepEqual(moving.saved.slice(20,-4),cropped.saved.slice(20,-4))
  assert.ok(Buffer.from(moving.saved).readBigUInt64LE(12)>300n)
  await embed.context().setOffline(false)
  const baseView=await mount('base')
  compareNative(baseView,'base')
  await embed.getByText('Load detail').click()
  await embed.getByText('Load detail').waitFor({state:'detached',timeout:3000})
  const upgraded=await capture()
  compareNative(upgraded,'north-mole')
  assert.notDeepEqual(baseView.saved,upgraded.saved)
  assert.deepEqual(upgraded.saved,fresh.saved)
  for(const id of ['mail','field']){
    const saved=await embed.evaluate(async id=>{
      const {load}=await import('./host.mjs')
      const edition=await load(id+'.pp',{portable:true})
      try{return Array.from(edition.save({sample:331n,viewport:{x:31,y:17,width:1300,height:800},
        outputWidth:130,outputHeight:80}))}finally{edition.close()}
    },id)
    const name=id+'.pr'
    writeFileSync(join(root,name),Buffer.from(saved))
    const result=await embed.evaluate(async({id,name})=>{
      const el=document.createElement('phase-paint')
      el.style.display='block'
      el.setAttribute('src',id+'.pp')
      el.setAttribute('view-src',name)
      const ready=new Promise((resolve,reject)=>{
        el.addEventListener('error',e=>reject(e.detail),{once:true})
        el.addEventListener('viewready',()=>{
          const c=el.querySelector('canvas'),gl=c.getContext('webgl2')
          const bytes=new Uint8Array(c.width*c.height*4)
          gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
          let rows=''
          for(let j=c.height-1;j>=0;j--)
            rows+=String.fromCharCode(...bytes.subarray(j*c.width*4,(j+1)*c.width*4))
          resolve({saved:Array.from(el.saveView()),rgba:btoa(rows)})
        },{once:true})
      })
      document.body.replaceChildren(el)
      return ready
    },{id,name})
    assert.deepEqual(result.saved,saved)
    const gpu=spawnSync('sdk/spatial/night-mail',[join(root,id+'.pp'),'--request',join(root,name)])
    assert.equal(gpu.status,0,gpu.stderr.toString())
    const pixels=Buffer.from(result.rgba,'base64')
    assert.equal(gpu.stdout.length,pixels.length)
    assert.ok(pixels.every((v,i)=>Math.abs(v-gpu.stdout[i])<=(i%4===3?0:1)))
  }
  await embed.close()
  console.log('Embedded PR01 views matched native indexed, layered and parallel panorama pixels and reached the u64 endpoint')
  console.log('Offline PN01 overview, reflection and moving detail matched fresh native processes')
  const still=await fjord.screenshot()
  await page.getByText('Play',{exact:true}).click()
  await page.waitForTimeout(500)
  assert(!still.equals(await fjord.screenshot()))
  await page.goto(origin)
  await page.waitForSelector('phase-paint canvas',{timeout:5000})
  assert.equal(await page.textContent('button'),'Play')
  const baseCanvas=page.locator('phase-paint canvas')
  const base=await baseCanvas.screenshot()
  await page.route('**/north-mole.pp',r=>r.abort(),{times:1})
  await page.getByText('Load detail').click()
  await page.getByText('Retry detail').waitFor({timeout:3000})
  assert(base.equals(await baseCanvas.screenshot()))
  await page.getByText('Play',{exact:true}).click()
  await page.waitForTimeout(300)
  await page.getByText('Pause',{exact:true}).click()
  assert(!base.equals(await baseCanvas.screenshot()))
  await page.getByText('Retry detail').click()
  await page.getByText('Retry detail').waitFor({state:'detached',timeout:3000})
  console.log('Missing optional edition kept moving. Retry succeeded.')
  const requests=[
    ['mail',1920,12460,16600,3440,1440,344,144],
    ['mail',1920,12460,16600,3440,1440,430,180],
    ['mail',5131,21219,19300,2481,1251,333,141],
    ['field',73,3439656,1439856,344,144,344,144],
    ['mail','18446744073709551615',0,0,68800,28800,344,144]
  ]
  await page.evaluate(async()=>{
    const {load}=await import('./host.mjs')
    window.views={}
    for(const id of ['north-mole','mail','field','light']){
      const scene=await load(id+'.pp',{portable:id==='mail'||id==='field'})
      const canvas=document.createElement('canvas')
      const renderer=await scene.createRenderer({canvas})
      views[id]={scene,canvas,renderer}
    }
    const l=views.light
    l.renderer.draw({sample:43200n})
    window.renderView=([id,t,x,y,width,height,w,h])=>{
      const {renderer,canvas}=views[id]
      canvas.width=w;canvas.height=h
      renderer.draw({sample:BigInt(t),viewport:{x,y,width,height}})
      const gl=canvas.getContext('webgl2')
      const bytes=new Uint8Array(w*h*4)
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
      if(gl.getError()!==0)throw Error('GL readback')
      let result=''
      for(let j=h-1;j>=0;j--)result+=String.fromCharCode(...bytes.subarray(j*w*4,(j+1)*w*4))
      return btoa(result)
    }
  })
  await page.evaluate(async()=>{
    const element=document.querySelector('phase-paint')
    element.setAttribute('src','mail.pp')
    const turns=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    for(let i=0;i<100&&!element.querySelector('canvas');i++)await turns()
    await turns()
    const canvas=element.querySelector('canvas')
    if(!canvas)throw Error(element.textContent)
    const gl=canvas.getContext('webgl2')
    const extension=gl.getExtension('WEBGL_lose_context')
    if(!extension)throw Error('Missing context test extension')
    window.recover=async()=>{
      const once=name=>new Promise(resolve=>canvas.addEventListener(name,resolve,{once:true}))
      const lost=once('webglcontextlost')
      extension.loseContext()
      await lost
      await turns()
      const restored=once('webglcontextrestored')
      extension.restoreContext()
      await restored
      for(let i=0;i<100&&element.querySelector('button')?.disabled;i++)await turns()
      await turns()
      if(gl.isContextLost()||!element.querySelector('button:enabled'))throw Error('Restore failed')
      element.removeAttribute('src')
      if(element.childElementCount)throw Error('Stale controls')
    }
    const {load}=await import('./host.mjs')
    const scene=await load('light.pp')
    const cpu=document.createElement('canvas')
    cpu.width=1720;cpu.height=720
    const context=cpu.getContext('2d')
    const renderer=await scene.createRenderer({canvas:cpu})
    renderer.draw({sample:0n})
    renderer.draw({sample:1n})
    if(!context.getImageData(0,0,1,1).data[3])throw Error('Missing CPU frame')
  })
  const requestsAfterLoad=[]
  page.on('request',req=>requestsAfterLoad.push(req.url()))
  await page.context().setOffline(true)
  await page.evaluate(()=>recover())
  // Mix GPU and 2D views in the same scene. A CPU draw reuses the
  // staging surfaces a restored context needs to populate its textures.
  const restored=await page.evaluate(async inject=>{
    const {scene,canvas}=views.light
    const {memory}=scene.info
    if(memory.inflatePasses!==1||memory.slots!==1)throw Error('Missing resident index')
    const resident=memory.linearBytes
    const gl=canvas.getContext('webgl2')
    const fallback=document.createElement('canvas')
    const ctx=fallback.getContext('2d',{alpha:false})
    const cpu=await scene.createRenderer({canvas:fallback})
    const sibling=document.createElement('canvas')
    const other=await scene.createRenderer({canvas:sibling})
    const otherGL=sibling.getContext('webgl2')
    if(!gl||!otherGL)throw Error('Indexed GPU unavailable')
    canvas.addEventListener('webglcontextlost',event=>event.preventDefault())
    function once(name){
      return new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(Error('Timeout '+name)),5000)
        canvas.addEventListener(name,()=>{clearTimeout(id);resolve()},{once:true})
      })
    }
    const records=[]
    for(const [sample,x,y,w,h] of [[0n,0,0,137,55],[617n,200,7,213,101],
        [(1n<<64n)-1n,546,250,101,49]]){
      const request={sample,viewport:{x,y,width:1720-x,height:720-y},outputWidth:w,outputHeight:h}
      for(const c of [canvas,fallback,sibling]){c.width=w;c.height=h}
      const ext=gl.getExtension('WEBGL_lose_context')
      if(!ext)throw Error('Missing context extension')
      const lost=once('webglcontextlost')
      ext.loseContext()
      await lost
      let failed=false
      try{views.light.renderer.draw(request)}catch(e){failed=e.message==='Graphics context lost'}
      if(!failed)throw Error('Lost context accepted a draw')
      cpu.draw(request)
      const expected=ctx.getImageData(0,0,w,h).data
      const check=(device,r)=>{
        r.draw(request)
        const out=new Uint8Array(w*h*4)
        device.readPixels(0,0,w,h,device.RGBA,device.UNSIGNED_BYTE,out)
        if(inject)out[0]^=1
        for(let i=0;i<out.length;i++){
          const j=(h-1-Math.floor(i/(4*w)))*4*w+i%(4*w)
          if(out[j]!==expected[i])throw Error('Indexed GPU mismatch at '+sample+' byte '+i)
        }
        if(r.nextChange(request)!==cpu.nextChange(request))throw Error('Deadline mismatch')
      }
      check(otherGL,other)
      await new Promise(resolve=>requestAnimationFrame(resolve))
      const ready=once('webglcontextrestored')
      ext.restoreContext()
      await ready
      views.light.renderer=await scene.createRenderer({canvas})
      check(gl,views.light.renderer)
      if(memory.linearBytes!==resident||memory.slots!==1)throw Error('Arena grew on restoration')
      records.push({request,frame:btoa(String.fromCharCode(...expected))})
    }
    cpu.close()
    other.close()
    return records
  },process.env.INJECT_INDEXED_GL==='1')
  const {openEdition}=await import('./request.mjs')
  const oracle=await openEdition(readFileSync(join(root,'light.pp')),
    {indexed:readFileSync(join(root,'pack.wasm')),limits:{maxPixels:213*101}})
  for(const {request,frame} of restored){
    const saved=oracle.save(request)
    const pr=join(root,'indexed.pr')
    writeFileSync(pr,saved)
    const native=spawnSync('sdk/native/out/check-request',[join(root,'light.pp'),pr])
    assert.equal(native.status,0,native.stderr.toString())
    assert.ok(native.stdout.subarray(saved.length).equals(Buffer.from(frame,'base64')))
  }
  oracle.close()
  assert.deepEqual(requestsAfterLoad,[])
  console.log('Offline context restoration, source removal and indexed CPU playback passed')
  for(const sample of ['288','0','18446744073709551615','1000000000','288']){
    const b=await page.evaluate(t=>{
      const {renderer,canvas}=views['north-mole']
      canvas.width=96;canvas.height=48
      const req={sample:BigInt(t)}
      renderer.draw(req)
      return [btoa(String.fromCharCode(...canvas.getContext('2d').getImageData(0,0,96,48).data)),renderer.events(req)]
    },sample)
    const n=spawnSync('sdk/native/out/mole',[join(root,'north-mole.pp'),sample])
    assert.equal(n.status,0,n.stderr?.toString())
    assert.deepEqual(Buffer.from(b[0],'base64'),n.stdout)
    assert.equal(b[1].join('\n'),n.stderr.toString().trim())
  }
  console.log('North Mole RGBA + events match in five fresh processes')
  for(const request of requests){
    const [id,...args]=request
    const n=spawnSync('sdk/spatial/night-mail',[...(id==='field'?['--field']:[]),...args.map(String)])
    assert.equal(n.status,0,n.stderr?.toString())
    const b=Buffer.from(await page.evaluate(r=>renderView(r),request),'base64')
    const saved=await page.evaluate(([id,t,x,y,width,height,outputWidth,outputHeight])=>
      Array.from(views[id].scene.save({sample:BigInt(t),viewport:{x,y,width,height},outputWidth,outputHeight})),request)
    const pr=join(root,'spatial.pr')
    writeFileSync(pr,Buffer.from(saved))
    const replay=spawnSync('sdk/spatial/night-mail',[join(root,id+'.pp'),'--request',pr])
    assert.equal(replay.status,0,replay.stderr.toString())
    assert(replay.stdout.equals(n.stdout),'Native spatial restore changed pixels')
    assert.equal(n.stdout.length,b.length)
    let sum=0,max=0,big=0
    for(let i=0;i<b.length;i++){
      const d=Math.abs(b[i]-n.stdout[i])
      if(i%4===3){assert.equal(b[i],255);assert.equal(d,0);continue}
      sum+=d;max=Math.max(max,d);big+=d>8
    }
    const mae=sum/(b.length*.75)
    console.log(request.join(' '),{mae,max,big})
    assert(max<=1&&mae<0.1)
  }
  // The display ticks regularly even when earlier callbacks delay ours.
  const jitter=await browser.newPage({reducedMotion:'no-preference'})
  await jitter.route('**/*',route=>{
    const f=new URL(route.request().url()).pathname
    if(f==='/element.mjs')return route.fulfill({path:join(root,'element.mjs')})
    if(f==='/host.mjs')return route.fulfill({contentType:'text/javascript',body:`
      export function get(){return Uint8Array.of(1)}
      export function load(){
        return {info:{profile:'layers',width:8,height:8,clocks:[],hz:60},close(){},
          restore(){return {sample:617n,outputWidth:8,outputHeight:8}},
          save({sample}){return sample},
          createRenderer(){return {draw({sample}){
            window.samples.push(Number(sample))
            if(sample===900n)return new Promise(resolve=>window.finishDraw=resolve)
          },
            nextChange({sample}){return sample+1n},close(){}}}}
      }`})
    return route.fulfill({contentType:'text/html',body:`
      <script>
      window.now=0
      performance.now=()=>window.now
      window.samples=[]
      window.queue=new Map()
      let id=0
      window.requestAnimationFrame=fn=>{queue.set(++id,fn);return id}
      window.cancelAnimationFrame=id=>queue.delete(id)
      </script>
      <script type="module" src="./element.mjs"></script>
      <phase-paint src="fixture" view-src="saved" style="display:block;height:8px" autoplay></phase-paint>`})
  })
  await jitter.goto(origin)
  await jitter.waitForFunction(()=>window.queue.size===1,null,{polling:10})
  const sequence=await jitter.evaluate(()=>{
    function step(t,lag){
      const [id,fn]=queue.entries().next().value
      queue.delete(id)
      window.now=t+lag
      fn(t)
    }
    for(let i=0;i<120;i++)step(1000+i*1000/60,i%2?0.1:10)
    step(3050,1)
    const button=document.querySelector('phase-paint button')
    button.click()
    step(3066,1)
    window.now+=60000
    button.click()
    step(63084,1)
    return window.samples
  })
  assert.deepEqual(sequence,[...Array.from({length:120},(_,i)=>617+i),740,741])
  // Supersede a worker draw, let the queued callback fire while busy,
  // then ensure the replacement still commits exactly once.
  const race=await jitter.evaluate(async()=>{
    const el=document.querySelector('phase-paint')
    const step=()=>{
      if(queue.size!==1)throw Error('Expected one pending frame, got '+queue.size)
      const [id,fn]=queue.entries().next().value
      queue.delete(id)
      window.now+=20
      return fn(window.now)
    }
    const first=el.seek(900).catch(error=>error.name)
    const drawing=step()
    const before=el.saveView()
    el.pause()
    const second=el.seek(42n)
    await step()
    window.finishDraw()
    await drawing
    await step()
    const result=[before,await first,await second,el.saveView(),queue.size]
    el.play()
    const playing=el.seek(288n)
    await step()
    result.push(await playing,el.saveView())
    await step()
    result.push(el.saveView(),queue.size)
    return result
  })
  assert.deepEqual(race,[741n,'AbortError',42n,42n,0,288n,288n,289n,1])
  await jitter.close()
  // A 26 ms draw plus a 2 ms deadline lookup at 24 Hz should request
  // the next animation frame immediately. The old host waited another
  // full 41.67 ms after the drawing work before requesting a callback.
  const paced=await browser.newPage({reducedMotion:'no-preference'})
  await paced.route('**/*',route=>{
    const f=new URL(route.request().url()).pathname
    if(f==='/element.mjs')return route.fulfill({path:join(root,'element.mjs')})
    if(f==='/host.mjs')return route.fulfill({contentType:'text/javascript',body:`
      export function get(){throw Error("Unexpected view")}
      export async function load(id){
        return {info:{profile:'layers',width:8,height:8,clocks:[],hz:24},close(){},
          createRenderer(){return {draw(){window.now+=26;if(id==='async')return Promise.resolve()},
            nextChange({sample}){window.now+=2;return sample+1n},close(){}}}}
      }`})
    return route.fulfill({contentType:'text/html',body:`
      <script>
      window.now=0
      performance.now=()=>window.now
      window.waits=[]
      const timeout=window.setTimeout
      window.setTimeout=(fn,ms)=>{window.waits.push(ms);return timeout(fn,ms)}
      </script>
      <script type="module" src="./element.mjs"></script>
      <phase-paint style="display:block" autoplay stats></phase-paint>`})
  })
  await paced.goto(origin)
  for(const mode of ['sync','async']){
    const result=await paced.evaluate(async mode=>{
      const el=document.querySelector('phase-paint')
      window.waits=[]
      const detail=await new Promise(resolve=>{
        el.addEventListener('framesubmit',e=>resolve(e.detail),{once:true})
        el.setAttribute('src',mode)
      })
      // Allow the host to finish scheduling before inspecting the timer.
      await Promise.resolve()
      el.removeAttribute('src')
      return {waits:window.waits,detail}
    },mode)
    assert.deepEqual(result.waits,[])
    assert.deepEqual(result.detail,{sample:0n,hz:24,selectedMs:0,callbackLagMs:0,submitMs:26,width:8,height:8})
  }
  await paced.close()
  console.log('Both schedulers account for draw and deadline cost')
  // A sleeping base has no visual edge. Time must still reach a detail
  // edition, and pausing must account for the interval since the last draw.
  const sleeper=await browser.newPage({reducedMotion:'no-preference'})
  await sleeper.route('**/*',route=>{
    const f=new URL(route.request().url()).pathname
    if(f==='/element.mjs')return route.fulfill({path:join(root,'element.mjs')})
    if(f==='/host.mjs')return route.fulfill({contentType:'text/javascript',body:`
      export function get(){throw Error("Unexpected view")}
      export async function load(id){
        return {info:{profile:'layers',width:8,height:8,clocks:[],hz:60},close(){},
          createRenderer(){return {draw({sample}){window.draws.push([id,Number(sample)])},
            nextChange({sample}){return id==='base'?null:sample+60n},close(){}}}}
      }`})
    return route.fulfill({contentType:'text/html',body:`
      <script>window.draws=[];window.now=0;performance.now=()=>window.now</script>
      <script type="module" src="./element.mjs"></script>
      <phase-paint style="display:block" autoplay src="base" detail-src="detail"></phase-paint>`})
  })
  await sleeper.goto(origin)
  await sleeper.waitForFunction(()=>window.draws.length===1)
  const draws=await sleeper.evaluate(async()=>{
    const [toggle,more]=document.querySelectorAll('button')
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    window.now=2000
    toggle.click()
    await frame()
    window.now=11000
    toggle.click()
    await frame()
    window.now=14000
    more.click()
    await frame()
    await frame()
    // The replacement has a one-second hold. Pausing halfway should
    // preserve it. Resume and pause on the exact next edge.
    window.now=14500
    toggle.click()
    await frame()
    window.now=15000
    toggle.click()
    await frame()
    window.now=15500
    toggle.click()
    await frame()
    return window.draws
  })
  await sleeper.close()
  assert.deepEqual(draws,[['base',0],['detail',300],['detail',360]])
  console.log('Sleeping base kept visible time through pause and detail replacement')
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  rmSync(root,{recursive:true})
}
