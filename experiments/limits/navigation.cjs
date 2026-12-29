const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const local=require('../giga/local.cjs')

async function check(){
  const hardware=process.argv.includes('--hardware')
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:hardware?
    ['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  try{
    const page=await browser.newPage({viewport:{width:860,height:540},hasTouch:true})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await local(page)
    let requests=0
    let release
    const blocked=new Promise(resolve=>release=resolve)
    await page.route('**/plate.frag',async route=>{
      requests++
      if(requests===1)return route.fulfill({status:503,body:'offline'})
      if(requests===2){await blocked;return route.fulfill({body:'invalid stale shader'})}
      return route.fallback()
    })
    await page.goto('http://127.0.0.1:8080/experiments/giga/?still')
    await page.getByText(/HTTP 503/).waitFor()
    await page.locator('#retry').click()
    await page.keyboard.press('t')
    await page.keyboard.press('r')
    await page.locator('#retry').click()
    await page.waitForFunction(()=>window.probe?.submitted>0)
    release()
    const view=()=>page.evaluate(()=>probe.view)
    assert.deepEqual(await view(),[13590,16596,.25,0])
    const renderer=await page.evaluate(()=>{
      const gl=probe.gl
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    assert.match(renderer,hardware?/NVIDIA|Intel|AMD|Apple/:/SwiftShader/i)
    const capture=async name=>{
      if(!process.argv.includes('--preview'))return
      await page.locator('canvas').screenshot({path:'/tmp/night-'+name+'.png'})
    }
    await page.evaluate(()=>document.querySelector('#status').hidden=true)
    await capture('room')
    const result=await page.evaluate(async inject=>{
      const key=key=>gl.canvas.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true}))
      const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
      const {gl}=probe
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
      const read=()=>{
        const bytes=new Uint8Array(4*w*h)
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        if(gl.getError()||gl.isContextLost())throw Error('Read failed')
        return bytes
      }
      let pixels=0
      function compare(name){
        const painted=read()
        const [x,y,s,t]=probe.view
        probe.render(t,x,y,s,0,w,h)
        const fresh=read()
        if(inject&&name==='room')painted[w*4-1]^=1
        const bad=painted.findIndex((v,i)=>v!==fresh[i])
        if(bad!==-1)throw Error(name+' differs at byte '+bad+' rgba '+painted.slice(bad,bad+8)+' vs '+fresh.slice(bad,bad+8))
        if(new Set(painted).size<8)throw Error(name+' empty')
        // Independently map corner and centre pixels to the 1:1 benchmark camera.
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(0,0,1,1)
        const sample=new Uint8Array(4)
        for(const [u,v] of [[0,0],[w-1,h-1],[w/2,h/2]]){
          const wx=x+Math.floor((u+.5)*3440*s/w)
          const wy=y+Math.floor((h-v-.5)*1440*s/h)
          probe.render(t,wx,wy-1439,1)
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sample)
          if(sample.some((c,i)=>painted[4*(v*w+u)+i]!==c))throw Error(name+' world sample '+[wx,wy])
        }
        gl.disable(gl.SCISSOR_TEST)
        pixels+=w*h
      }
      const before=probe.submitted,merged=probe.replaced
      for(let i=0;i<17;i++)key(i%2?'ArrowLeft':'ArrowRight')
      await next()
      if(probe.submitted!==before+1||probe.replaced!==merged+16)throw Error('stale pan submitted')
      compare('room')
      for(const dir of ['ArrowUp','ArrowLeft','ArrowDown']){
        key(dir)
        await next()
        compare(dir)
      }
      const canvas=gl.canvas,r=canvas.getBoundingClientRect()
      function tap(a,b){
        for(const type of ['pointerdown','pointerup'])
          canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:r.left+a*r.width,clientY:r.top+b*r.height}))
      }
      for(const [a,b] of [[0,0],[1,0],[0,1],[1,1],[.51,.74]]){
        key('Escape')
        tap(a,b)
        await next()
        const [x,y,s]=probe.view
        if(s!==1||x!==Math.min(65360,Math.max(0,Math.round(a*68800-1720)))||
           y!==Math.min(27360,Math.max(0,Math.round(b*28800-720))))throw Error('edge clamp '+probe.view)
        compare('boundary')
        key(a===1?'ArrowLeft':'ArrowRight')
        await next()
        compare('pan')
      }
      const idle=probe.submitted
      await next();await next()
      if(idle!==probe.submitted)throw Error('idle draw')
      return {pixels,merged:16,idleDraws:0}
    },process.argv.includes('--inject'))
    await capture('water')
    await page.keyboard.press('Escape')
    await page.mouse.click(1,91)
    await capture('edge')
    const edge=await view()
    assert.deepEqual(edge,[0,0,1,0])
    for(const [width,height] of [[320,660],[1100,180],[3440,1440],[860,540]]){
      const previous=await page.evaluate(()=>probe.submitted)
      await page.setViewportSize({width,height})
      await page.waitForFunction(()=>Math.abs(probe.gl.drawingBufferWidth-probe.gl.canvas.getBoundingClientRect().width)<1)
      await page.waitForFunction(n=>probe.submitted>n,previous)
      assert.deepEqual(await view(),edge)
      if(width===320)await page.locator('#playback').tap({trial:true})
      if(width===3440)assert.deepEqual(await page.evaluate(()=>[probe.gl.drawingBufferWidth,probe.gl.drawingBufferHeight]),[3440,1440])
    }
    await page.keyboard.press('Escape')
    await page.mouse.move(430,270)
    await page.mouse.wheel(0,-100)
    await page.waitForFunction(()=>probe.view[2]<20)
    const [x,y,s]=await view()
    assert.equal(x+1720*s,34400)
    assert.equal(y+720*s,14400)
    await page.evaluate(()=>{
      const canvas=probe.gl.canvas
      function touch(type,pointerId,clientX){
        canvas.dispatchEvent(new PointerEvent(type,{pointerId,clientX,clientY:270,pointerType:'touch'}))
      }
      touch('pointerdown',1,380)
      touch('pointerdown',2,480)
      touch('pointermove',1,330)
      touch('pointermove',2,530)
      touch('pointercancel',1,330)
      touch('pointerup',2,530)
    })
    const [px,py,ps]=await view()
    assert.equal(px+1720*ps,34400)
    assert.equal(py+720*ps,14400)
    assert.ok(ps<s)
    await page.keyboard.press('r')
    await page.keyboard.press('s')
    await page.waitForFunction(()=>document.querySelector('#metrics').textContent.includes('1 sampled'))
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(()=>document.querySelector('#metrics').textContent.includes('1 cached'))
    const saved=await view()
    await page.evaluate(()=>{
      window.loss=probe.gl.getExtension('WEBGL_lose_context')
      loss.loseContext()
    })
    await page.waitForFunction(()=>!probe.ready)
    await page.evaluate(()=>loss.restoreContext())
    await page.waitForFunction(()=>probe.ready&&document.querySelector('#metrics').textContent.includes('1 sampled'))
    assert.deepEqual(await view(),saved)
    await page.keyboard.press('s')
    await page.locator('#playback').click()
    await page.waitForFunction(()=>probe.view[3]>0)
    const hidden=await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
      return [probe.view[3],probe.submitted]
    })
    await page.keyboard.press('c')
    await page.waitForTimeout(200)
    assert.deepEqual(await page.evaluate(()=>[probe.view[3],probe.submitted]),hidden)
    await page.evaluate(()=>{
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForFunction(t=>probe.view[3]!==t,hidden[0])
    assert.deepEqual((await view()).slice(0,3),[12460,16600,1])
    assert.deepEqual(errors,[])
    console.log({renderer,requests,...result,restored:saved,hidden})
  }finally{await browser.close()}
}
check().catch(error=>{console.error(error);process.exitCode=1})
