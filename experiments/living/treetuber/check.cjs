const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME})
 try{
  const context=await b.newContext({viewport:{width:1360,height:800}})
  const p=await context.newPage()
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  const url='https://paint.test/experiments/living/treetuber/'
  let fallback=false
  await p.context().route('**/*',r=>{
    const loc=new URL(r.request().url())
    const file=path.resolve(__dirname,'../../..','.'+loc.pathname+(loc.pathname.endsWith('/')?'index.html':''))
    if(loc.origin!=='https://paint.test'||!(file.startsWith(__dirname+'/')||file===path.resolve(__dirname,'../../../blood.wasm')&&!fallback))return r.abort()
    return r.fulfill({path:file,...(file.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
  })
  await p.context().addInitScript(()=>{
    window.attempts=0
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:()=>{window.attempts++;throw Error('disabled')}}})
  })
  const visit=async(query='')=>{
    await p.goto(url+query)
    await p.waitForFunction(()=>document.querySelector('canvas').dataset.engine,null,{timeout:4000})
    assert.equal(await p.evaluate(()=>window.attempts),0)
    assert.equal(await p.locator('canvas').getAttribute('data-engine'),fallback?'JS':'Blood')
  }
  const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+name+'.png',omitBackground:true})}
  if(process.env.TAKES_ONLY){await require("./performance.cjs")(p,visit,shot);assert.deepEqual(errors,[]);return}
  await visit()
  await p.waitForTimeout(1400)
  await shot('desk')
  // Synthetic moving colour bars, encoded and decoded locally. No device input.
  await p.click('#mic')
  assert.match(await p.textContent('#status'),/Mic unavailable/)
  assert.equal(await p.evaluate(()=>window.attempts),1)
  await p.click('#demo')
  await p.fill('#smile','1')
  await p.fill('#voice','0.7')
  await p.fill('#name','Sedge')
  await p.click('#call')
  await p.click('#shock')
  await p.selectOption('#back','light')
  await shot('light')
  await p.selectOption('#back','dark')
  await shot('dark')
  await p.fill('#scale','0.65')
  await p.selectOption('#anchor','right')
  await p.selectOption('#back','video')
  await p.evaluate(async()=>{
    const c=document.createElement('canvas'),g=c.getContext('2d')
    c.width=320;c.height=240
    const stream=c.captureStream(24),rec=new MediaRecorder(stream,{mimeType:'video/webm'})
    const chunks=[]
    rec.ondataavailable=e=>chunks.push(e.data)
    const done=new Promise(resolve=>rec.onstop=resolve)
    rec.start()
    for(let i=0;i<16;i++){
      for(let j=0;j<6;j++){
        g.fillStyle='hsl('+(j*46+i*10)+' 42% 52%)'
        g.fillRect(j*54,0,54,240)
      }
      await new Promise(resolve=>setTimeout(resolve,52))
    }
    rec.stop();await done
    stream.getTracks().forEach(t=>t.stop())
    const dt=new DataTransfer()
    dt.items.add(new File(chunks,'bars.webm',{type:'video/webm'}))
    const input=document.querySelector('#video')
    input.files=dt.files;input.dispatchEvent(new Event('change'))
  })
  await p.waitForFunction(()=>document.querySelector('video').currentTime>.08,null,{timeout:5000})
  await shot('video')
  // Pair a second page through a local BroadcastChannel, with no autonomous clock.
  await p.click('#link')
  const follower=await p.context().newPage()
  follower.on('pageerror',e=>errors.push(e.message))
  await follower.goto(url+await p.getAttribute('#follow','href'))
  const pixels=page=>page.evaluate(()=>document.querySelector('canvas').toDataURL())
  await p.click('#pause')
  await p.uncheck('#water')
  await follower.waitForFunction(()=>document.querySelector('canvas').height===228,null,{timeout:5000})
  assert.equal((await pixels(follower))===(await pixels(p)),true)
  const frozen=await pixels(follower)
  await p.click('#live')
  await p.evaluate(()=>window.treeSignal({yaw:-1,tilt:.5,voice:.8,smile:1}))
  await p.waitForTimeout(380)
  await p.click('#pause')
  await p.waitForTimeout(120)
  assert.ok(frozen!==await pixels(follower))
  assert.ok((await pixels(p))===(await pixels(follower)))
  await p.click('#link')
  const stopped=await pixels(follower)
  await p.click('#pause')
  await p.waitForTimeout(240)
  assert.ok((await pixels(follower))===stopped)
  await follower.close()
  await p.check('#water')
  await p.keyboard.press('h')
  assert.equal(await p.isVisible('aside'),false)
  await p.keyboard.press('h')
  await p.click('details:last-child summary')
  await p.click('#record')
  await p.waitForTimeout(330)
  await p.click('#record')
  await p.fill('#scale','1')
  await p.selectOption('#anchor','left')
  await p.uncheck('#water')
  await p.click('#replay')
  assert.equal(Number(await p.inputValue('#scale')),.65)
  assert.equal(await p.inputValue('#anchor'),'right')
  assert.equal(await p.isChecked('#water'),true)
  await p.waitForFunction(()=>document.querySelector('#status').textContent==='Replay complete.',null,{timeout:5000})
  const link=await p.getAttribute('#open','href')
  assert.match(link,/anchor=right/)
  await visit(link)
  assert.equal(await p.isVisible('aside'),false)
  const alpha=await p.evaluate(async()=>{
    const {paint}=await import('./paint.mjs')
    const {initial}=await import('./driver.mjs')
    const pixels=paint({...initial(),voice:.8,glow:.7,shimmer:.5},{overlay:true,water:true,effects:true})
    const probe=document.createElement('canvas')
    probe.width=384;probe.height=288
    const g=probe.getContext('2d',{willReadFrequently:true})
    const image=new ImageData(new Uint8ClampedArray(pixels.buffer),384,288)
    const plates=[]
    for(const color of ['#fff','#000']){
      g.fillStyle=color;g.fillRect(0,0,384,288)
      g.putImageData(image,0,0)
      plates.push(g.getImageData(0,0,384,288).data)
    }
    let edge=-1
    for(let i=3;i<plates[0].length;i+=4)if(image.data[i]>0&&image.data[i]<255){edge=i-3;break}
    if(edge<0)throw Error('root reflection supplies an antialiased alpha sample')
    const rawSame=plates[0].every((v,i)=>v===plates[1][i])
    const composites=[]
    for(const color of ['#fff','#000']){
      const plate=document.createElement('canvas');plate.width=384;plate.height=288
      const c=plate.getContext('2d',{willReadFrequently:true})
      c.fillStyle=color;c.fillRect(0,0,384,288);c.drawImage(probe,0,0)
      composites.push(c.getImageData(edge/4%384,Math.floor(edge/4/384),1,1).data)
    }
    return {rawSame,alpha:image.data[edge+3],light:Array.from(composites[0]),dark:Array.from(composites[1])}
  })
  assert.equal(alpha.rawSame,true)
  assert.ok(alpha.alpha>0&&alpha.alpha<255)
  assert.equal(alpha.light[3],255)
  assert.equal(alpha.dark[3],255)
  assert.ok(alpha.light[0]>alpha.dark[0])
  await shot('alpha')
  const measure=()=>p.evaluate(async()=>{
    const c=document.querySelector('canvas'),ctx=c.getContext('2d')
    const before=ctx.getImageData(160,218,50,23).data
    const times=[],nextRefresh=[]
    let resolve
    const put=ctx.putImageData.bind(ctx)
    ctx.putImageData=(...args)=>{
      put(...args)
      if(resolve){resolve(performance.now());resolve=null}
    }
    const sample=async voice=>{
      const end=new Promise(r=>resolve=r)
      const start=performance.now()
      window.treeSignal({voice,smile:1,yaw:.7,tilt:.8})
      times.push((await end)-start)
      await new Promise(resolve=>requestAnimationFrame(()=>resolve()))
      nextRefresh.push(performance.now()-start)
    }
    for(let i=0;i<40;i++)await sample(i%2)
    const after=ctx.getImageData(160,218,50,23).data
    times.sort((a,b)=>a-b)
    nextRefresh.sort((a,b)=>a-b)
    return {nextRafMedian:nextRefresh[19],nextRafP95:nextRefresh[37],median:times[19],p95:times[37],max:times.at(-1),changed:after.some((x,i)=>x!==before[i]),
      corner:ctx.getImageData(0,0,1,1).data[3]}
  })
  const results=await measure()
  console.log('40 supplied signals to putImageData, ms',results)
  assert.ok(results.changed)
  assert.equal(results.corner,0)
  await visit('?demo=0')
  const scene=await measure()
  console.log('40 full scene signals to putImageData, ms',scene)
  assert.ok(scene.changed)
  assert.equal(scene.corner,255)
  const parity=await p.evaluate(async()=>{
    const {blood}=await import('./blood.mjs')
    const {paint}=await import('./paint.mjs')
    const {initial}=await import('./driver.mjs')
    const cycle=await blood()
    for(let i=0;i<16;i++){
      const state={...initial(),wind:i/3}
      const a=paint(state),b=paint(state,{cycle})
      if(!a.every((x,j)=>x===b[j]))return false
    }
    return !!cycle
  })
  assert.ok(parity)
  await require('./performance.cjs')(p,visit,shot)
  fallback=true
  await p.setViewportSize({width:390,height:844})
  await visit()
  await shot('mobile')
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await p.locator('canvas').focus()
  await p.keyboard.down('Space')
  await p.keyboard.down('s')
  await p.waitForTimeout(400)
  await p.keyboard.up('Space')
  await p.keyboard.up('s')
  assert.equal(await p.getAttribute('#demo','aria-pressed'),'false')
  await p.mouse.move(150,160);await p.mouse.down();await p.mouse.move(300,85);await p.mouse.up()
  assert.deepEqual(errors,[])
 }finally{await b.close()}
})()
