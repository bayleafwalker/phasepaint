const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
 const software=process.argv.includes('--software')
 const artOnly=process.argv.includes('--art-only'),inhabitedOnly=process.argv.includes('--inhabited-only')
 const timerCheck=process.argv.includes('--timer-check'),stallCheck=process.argv.includes('--stall-check')
 if(software&&!artOnly&&!inhabitedOnly&&!timerCheck&&!stallCheck)throw Error('--software is only valid with focused correctness checks; use hardware for timing checks')
 if(artOnly&&inhabitedOnly)throw Error('choose one focused check')
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:!process.env.HEADED,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=wayland',...(software?['--enable-unsafe-swiftshader']:[]),...(process.argv.includes('--uncapped')?['--disable-frame-rate-limit','--disable-gpu-vsync']:[])]})
 try{
   const page=await browser.newPage({hasTouch:true,viewport:{width:timerCheck||stallCheck?860:3440,height:timerCheck||stallCheck?540:1440}})
   const local=process.argv.includes('--local')
   if(local)await require('./local.cjs')(page)
   async function fixture(route){
     if(!local)return route.fetch()
     const file=new URL(route.request().url()).pathname.split('/').pop()
     return {text:()=>require('node:fs').readFileSync(__dirname+'/'+file,'utf8')}
   }
   page.on('pageerror',console.error)
   page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
   if(process.argv.includes('--mock-gpu-timer')||process.argv.includes('--mock-slow-gpu-timer'))await page.addInitScript(({slow})=>{
     const proto=WebGL2RenderingContext.prototype
     const extension={TIME_ELAPSED_EXT:0x88bf,GPU_DISJOINT_EXT:0x8fbb}
     const getExtension=proto.getExtension
     proto.getExtension=function(name){return name==='EXT_disjoint_timer_query_webgl2'?extension:getExtension.call(this,name)}
     proto.createQuery=()=>({})
     proto.beginQuery=()=>{}
     proto.endQuery=()=>{}
     proto.deleteQuery=()=>{}
     const getParameter=proto.getParameter
     proto.getParameter=function(name){return name===extension.GPU_DISJOINT_EXT?false:getParameter.call(this,name)}
     proto.getQueryParameter=function(query,name){return name===this.QUERY_RESULT_AVAILABLE?true:slow?150000000:2000000}
     if(slow)proto.drawArrays=()=>{}
   },{slow:process.argv.includes('--mock-slow-gpu-timer')})
   if(process.argv.includes('--no-gpu-timer')){
     await page.route('**/viewer.js',async route=>{
       const response=await fixture(route)
       const body=(await response.text()).replace("gpuTimer=gl.getExtension('EXT_disjoint_timer_query_webgl2')","gpuTimer=null")
       await route.fulfill(local?{body,contentType:'text/javascript'}:{response,body})
     })
   }
   if(process.argv.includes('--omit-frame-gap-guard')){
     await page.route('**/viewer.js',async route=>{
       const response=await fixture(route)
       const body=(await response.text()).replace(
         "    if(load && previous!==null && now-previous>100){\n      stop('Stopped after frame gap >100 ms')\n      return\n    }\n",'')
       await route.fulfill(local?{body,contentType:'text/javascript'}:{response,body})
     })
   }
   if(process.argv.includes('--cut-sail')||process.argv.includes('--freeze')){
     await page.route('**/plate.frag',async route=>{
       const response=await fixture(route)
       let body=await response.text()
       if(process.argv.includes('--cut-sail'))body=body.replace('p.y>447.','p.y>472.')
       if(process.argv.includes('--freeze'))body=body.replace('float t=fract(time*','float t=fract(0.*')
       await route.fulfill(local?{body,contentType:'text/javascript'}:{response,body})
     })
   }
   await page.goto((process.env.ORIGIN||'http://127.0.0.1:8080')+'/experiments/giga/?still')
   await page.waitForFunction(()=>window.probe,null,{timeout:10000})
   const model=await page.evaluate(()=>{
     const {gl}=probe,ext=gl.getExtension('WEBGL_debug_renderer_info')
     return [probe.engine,gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)]
   })
   console.log(model)
   assert.equal(model[0],'blood')
   assert.match(model[1],software?/SwiftShader|llvmpipe/i:/NVIDIA|AMD|Intel/)
   if(timerCheck){
     await page.keyboard.press('s')
     await page.waitForTimeout(1000)
     const metrics=await page.locator('#metrics').textContent()
     assert.match(metrics,/GPU (draw [\d.]+ ms async|timer unavailable)/)
     assert.doesNotMatch(metrics,/Draw \+ sync/)
     if(process.argv.includes('--no-gpu-timer'))assert.match(metrics,/GPU timer unavailable/)
     if(process.argv.includes('--mock-gpu-timer'))assert.match(metrics,/GPU draw 2\.00 ms async/)
     if(process.argv.includes('--mock-slow-gpu-timer')){
       assert.match(metrics,/GPU draw 150\.00 ms async/)
       await page.locator('#run').click()
       await page.waitForFunction(()=>probe.load===0)
       assert.match(await page.locator('#note').textContent(),/Stopped after GPU draw >100 ms/)
     }
     console.log(JSON.stringify({metrics:metrics.split('\n').slice(0,3),fallback:metrics.includes('timer unavailable')}))
     return
   }
   if(stallCheck){
     await page.keyboard.press('s')
     await page.locator('#run').click()
     await page.waitForFunction(()=>probe.draws>=8)
     await page.evaluate(()=>{
       const until=performance.now()+150
       while(performance.now()<until){}
     })
     if(process.argv.includes('--omit-frame-gap-guard')){
       await page.waitForTimeout(500)
       assert.notEqual(await page.evaluate(()=>probe.load),0,'guard mutation should leave stress active after a frame gap')
       await page.locator('#run').click()
       console.log(JSON.stringify({stallMs:150,guardRemoved:true,unsafeRunContinued:true}))
       return
     }
     await page.waitForFunction(()=>probe.load===0)
     const note=await page.locator('#note').textContent()
     assert.match(note,/Stopped after frame gap >100 ms/)
     assert.match(note,/\d+ draws in /)
     console.log(JSON.stringify({stallMs:150,stopped:true,reason:note.split(' · ')[0]}))
     return
   }
   if(process.argv.includes('--preview')){
     await page.locator('#status').evaluate(s=>s.hidden=true)
     await page.screenshot({path:'/tmp/phase-giga.png'})
     await page.mouse.click(1800,680)
     await page.screenshot({path:'/tmp/phase-giga-detail.png'})
     await page.keyboard.press('c')
     await page.screenshot({path:'/tmp/phase-giga-town.png'})
     await page.keyboard.press('Escape')
     await page.mouse.click(940,942)
     await page.screenshot({path:'/tmp/phase-giga-fleet.png'})
     await page.keyboard.press('s')
     await page.screenshot({path:'/tmp/phase-giga-stats.png'})
     return
   }
   await page.mouse.click(1800,680)
   assert.equal(await page.evaluate(()=>probe.view[2]),1)
   await page.mouse.move(1800,680)
   await page.mouse.down()
   await page.mouse.move(2000,650)
   await page.mouse.up()
   assert.deepEqual(await page.evaluate(()=>probe.view.slice(0,3)),[34080,12910,1])
   await page.keyboard.press('Escape')
   assert.deepEqual(await page.evaluate(()=>probe.view.slice(0,3)),[0,0,20])
   await page.keyboard.press('Space')
   await page.waitForFunction(()=>probe.view[3]>0)
   await page.keyboard.press('Space')
   await page.keyboard.press('t')
   assert.equal(await page.evaluate(()=>probe.view[2]),1)
   const startX=await page.evaluate(()=>probe.view[0])
   await page.keyboard.press('Space')
   await page.waitForFunction(x=>probe.view[0]!==x,startX)
   await page.keyboard.press('Space')
   await page.keyboard.press('c')
   assert.deepEqual(await page.evaluate(()=>probe.view.slice(0,3)),[12460,16600,1])
   await page.keyboard.press('Escape')
   if(process.argv.includes('--stress')){
     await page.setViewportSize({width:320,height:660})
     await page.emulateMedia({reducedMotion:'reduce'})
     await page.reload()
     await page.waitForFunction(()=>window.probe)
     const play=page.locator('#playback')
     assert.equal(await play.textContent(),'Play')
     await play.tap()
     await page.waitForFunction(()=>probe.view[3]>0)
     await play.tap()
     assert.equal(await play.textContent(),'Play')
     await page.keyboard.press('s')
     await page.locator('#run').click()
     await page.waitForFunction(()=>probe.draws>=64)
     assert.equal(await page.evaluate(()=>probe.load),8)
     await page.locator('[data-view=fit]').tap()
     assert.equal(await page.evaluate(()=>probe.load),0)
     assert.equal(await play.textContent(),'Play')
     await page.selectOption('#mode','1')
     await page.locator('#run').click()
     await page.waitForFunction(()=>probe.load===1&&probe.draws>=20)
     await page.waitForFunction(()=>probe.load===0,null,{timeout:12000})
     assert.match(await page.locator('#note').textContent(),/Complete/)
     console.log(await page.locator('#note').textContent())
     return
   }
   const result=await page.evaluate(async ({inject,skip,frozen,artOnly,inhabitedOnly})=>{
     const {gl,render}=probe
     const sample=new Uint8Array(4)
     function sync(x=0,y=0){
       gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sample)
       if(gl.getError()!==gl.NO_ERROR || gl.isContextLost())throw Error('GPU readback failed')
       return new Uint32Array(sample.buffer)[0]
     }
     if(artOnly||inhabitedOnly){
       gl.enable(gl.SCISSOR_TEST)
       gl.scissor(0,1440-80,80,80)
     }
     const models=[]
     for(const name of ['js','rust','blood']){
       const engine=await kernel(name)
       if(engine.name!==name)throw Error('missing '+name)
       models.push(inks(engine))
     }
     const first=models[0](0).slice()
     for(let i=0;i<=5760;i++){
       const a=models[0](i)
       for(let j=1;j<3;j++)if(models[j](i).some((v,k)=>v!==a[k]))throw Error('palette mismatch '+i)
       if(i===5760 && first.some((v,k)=>v!==a[k]))throw Error('palette wrap failed')
     }
     function read(t,x,y,stride,u,v){
       render(t,x,y,stride)
       const bytes=new Uint8Array(64*64*4)
       gl.readPixels(u,1440-v-64,64,64,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
       return new Uint32Array(bytes.buffer)
     }
     if(inhabitedOnly){
       const scenes=[
         {name:'train passenger',x:992.3,y:341.7,follow:true},
         {name:'town room',x:357.3,y:417.5,follow:false}
       ]
       const results=[]
       for(const scene of scenes){
         const originX=Math.round(scene.x*40),originY=Math.round(scene.y*40)
         const base=read(0,originX,originY,1,0,0)
         const replay=read(0,originX,originY,1,0,0)
         if(base.some((value,i)=>value!==replay[i]))throw Error('non-deterministic seek in '+scene.name)
         const movedX=scene.follow?Math.round((scene.x+2320*900/5760)*40):originX
         const moved=read(900,movedX,originY,1,0,0)
         const changes=base.reduce((count,value,i)=>count+(value!==moved[i]),0)
         if(changes<40)throw Error('no visible passenger or room animation in '+scene.name+' ('+changes+' pixels)')
         let silhouetteChanges=0
         for(const tick of [180,360,540,720,900]){
           const x=scene.follow?Math.round((scene.x+2320*tick/5760)*40):originX
           const frame=read(tick,x,originY,1,0,0)
           silhouetteChanges=Math.max(silhouetteChanges,base.reduce((count,value,i)=>count+(((value&255)<66)!==((frame[i]&255)<66)?1:0),0))
         }
         if(silhouetteChanges<40)throw Error('no visible passenger or room gesture in '+scene.name+' ('+silhouetteChanges+' silhouette pixels)')
         const shifted=read(0,originX-7,originY-11,1,7,11)
         if(base.some((value,i)=>value!==shifted[i]))throw Error('room drift across viewport in '+scene.name)
         results.push({scene:scene.name,changedPixels:changes,silhouetteChanges,deterministic:true,overlap:true})
       }
       return {window:'64 × 64',scenes:results}
     }
     if(artOnly){
       const sail=[]
       for(const y of [468.6,474.6]){
         const worldY=Math.round(y*40)
         render(0,18832,worldY,1)
         sync(0,1439)
         const colour=sample.slice()
         if(colour[0]<130 || colour[0]>166 || colour[1]>76 || colour[2]>76)
           throw Error('sail cut at '+y+' '+colour)
         // Moving a world sample within the viewport must preserve its colour.
         render(0,18825,worldY-7,1)
         sync(7,1432)
         if(sample.some((channel,i)=>channel!==colour[i]))
           throw Error('sail changed across viewport at '+y)
         sail.push(Array.from(colour))
       }
       return {sailSamples:sail.length,windowMatches:true}
     }
     const a=read(0,30960,12960,1,3376,120)
     const b=read(5760,34336,13080,1,0,0)
     if(inject)b[0]^=1
     if(a.some((v,i)=>v!==b[i]))throw Error('tile boundary or wrap mismatch')
     const water=read(0,42000,21500,1,0,0)
     const later=read(400,42000,21500,1,0,0)
     if(water.every((v,i)=>v===later[i]))throw Error('static water')
     const train=read(0,32000,13500,1,0,0)
     const readAhead=read(400,32000,13500,1,0,0)
     if(train.every((v,i)=>v===readAhead[i]))throw Error('static carriage')
     // At tick zero the far boat passes in front of town. Sample the
     // copper sail above y=472 and below, on the same thread of canvas.
     for(const y of [468.6,474.6]){
       render(0,18832,Math.round(y*40),1)
       sync(0,1439)
       const [r,g,b]=sample
       if(r<130 || r>166 || g>76 || b>76)throw Error('sail cut at '+y+' '+[r,g,b])
     }
     function silhouettes(t,x,y){
       return read(t,Math.round(40*x),Math.round(40*y),1,0,0).map(rgb=>(rgb&255)<66?1:0)
     }
     function gesture(name,x,y,tracking){
       const base=silhouettes(0,x,y)
       let changes=0
       for(const t of [180,360,540,720,900]){
         const next=silhouettes(t,x+(tracking?2320*t/5760:0),y)
         changes=Math.max(changes,next.reduce((n,k,i)=>n+(k!==base[i]),0))
       }
       if(changes<40)throw Error('no visible gesture in '+name+' '+changes)
     }
     gesture('carriage',992.3,341.7,true)
     gesture('town',357.3,417.5,false)
     function summarize(ts){
       ts.sort((a,b)=>a-b)
       return {samples:ts.length,median:ts[ts.length>>1],p95:ts[Math.floor(.95*ts.length)],worst:ts.at(-1),late144:ts.filter(v=>v>1000/144).length}
     }
     // Reference one world sample through a scissored 1:1 camera.
     // The timed overview instead selects the same point at stride 20.
     // Bright green is outside the artwork and catches even an isolated
     // skipped draw during an otherwise static run of pixels.
     gl.clearColor(0,1,0,1)
     function checked(x,y){
       const colour=sync(x,y)
       if(sample[0]===0&&sample[1]===255&&sample[2]===0)throw Error('skipped draw')
       return colour
     }
     function bench(native){
       const times=[],expected=[]
       const u=2328,v=299
       gl.enable(gl.SCISSOR_TEST)
       gl.scissor(u,v,1,1)
       for(let i=0;i<416;i++){
         const x=native?i%20*3440:u*19+10
         const y=native?Math.floor(i/20)%20*1440:(1439-v)*19+10
         gl.clear(gl.COLOR_BUFFER_BIT)
         render(i*3,x,y,1)
         expected.push(checked(u,v))
       }
       gl.disable(gl.SCISSOR_TEST)
       if(new Set(expected).size<16)throw Error('reference stalled')
       for(let i=0;i<416;i++){
         const start=performance.now()
         gl.clear(gl.COLOR_BUFFER_BIT)
         if(native)render(i*3,i%20*3440,Math.floor(i/20)%20*1440,1)
         else if(!skip || i!==123)render(frozen?0:i*3)
         if(checked(u,v)!==expected[i])throw Error('wrong timed pixel at '+i)
         if(i>=32)times.push(performance.now()-start)
       }
       return summarize(times)
     }
     const overview=bench(false),roaming=bench(true)
     // Sweep the complete native grid at one fixed instant. Every tile is
     // drawn to the entire framebuffer and synchronized before reuse.
     const samples=new Set(),tiles=[]
     const begin=performance.now()
     for(let y=0;y<28800;y+=1440)for(let x=0;x<68800;x+=3440){
       const start=performance.now()
       gl.clear(gl.COLOR_BUFFER_BIT)
       render(1920,x,y,1)
       samples.add(checked(1720,720))
       tiles.push(performance.now()-start)
     }
     const elapsed=performance.now()-begin
     if(samples.size<150 || tiles.length!==400)throw Error('incomplete grid')
     const callback=[]
     let last
     for(let i=0;i<137;i++){
       const now=await new Promise(r=>requestAnimationFrame(r))
       if(i>16)callback.push(now-last)
       last=now
       render(Math.floor(now*.24)%5760)
     }
     return {overview,roaming,grid:{elapsed,tiles:summarize(tiles),distinctCentres:samples.size},callbackHz:120000/callback.reduce((a,b)=>a+b),callbacks:summarize(callback)}
   },{inject:process.argv.includes('--inject'),skip:process.argv.includes('--skip'),frozen:process.argv.includes('--stall'),artOnly,inhabitedOnly})
   console.log(JSON.stringify(result,null,2))
 }finally{await browser.close()}
})()
