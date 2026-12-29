const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']})
 try{
  const p=await b.newPage({viewport:{width:1290,height:720},reducedMotion:'reduce'})
  const root=path.resolve(__dirname,'../..')
  if(!process.env.LIVE)await p.route('https://paint.test/**',r=>{
    const f=path.resolve(root,'.'+new URL(r.request().url()).pathname)
    return f.startsWith(root+'/')?r.fulfill({path:f,...(f.endsWith('.mjs')?{contentType:'text/javascript'}:{})}):r.abort()
  })
  p.on('pageerror',console.error)
  p.on('console',m=>{if(m.type()==='error')console.error(m.text())})
  await p.goto((process.env.LIVE||'https://paint.test/experiments/tidebook/index.html')+(process.env.LEAN?'?lean':''))
  await p.waitForFunction(()=>document.querySelector('canvas').dataset.ready||!document.querySelector('output').textContent.startsWith('Opening'))
  console.log(await p.locator('output').textContent())
  assert.equal(await p.locator('canvas').getAttribute('data-ready'),'blood')
  const shot=async n=>p.locator('canvas').screenshot({path:'/tmp/'+(process.env.LEAN?'lean-':'tide-')+n+'.png'})
  if(process.env.MEASURE){
    console.log(await p.evaluate(()=>{
      const gl=canvas.getContext('webgl2'),debug=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):'masked'
      canvas.width=3440;canvas.height=1440
      const timings={},probe=new Uint8Array(4)
      const planted=Array.from({length:12},(_,i)=>({x:23000+i%6*7160,y:19600+5800*Math.floor(i/6),born:opened-315576000,care:3600,visits:6}))
      for(const [name,minute,weather,list] of [['sunset',1036,'clear',[]],['night',0,'clear',[]],['full',0,'storm',planted]]){
        bay.scrub(held,minute)
        $('weather').value=weather
        const elapsed=[]
        for(let i=0;i<35;i++){
          const start=performance.now()
          draw(held+i/24,[0,0,20],list)
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,probe)
          if(i>=5)elapsed.push(performance.now()-start)
        }
        elapsed.sort((a,b)=>a-b)
        timings[name]=[elapsed[14],elapsed[28]]
        if(gl.getError()||gl.isContextLost())throw Error('timing read failed')
      }
      return {renderer,timings}
    }))
    return
  }
  const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('phasepaint.tides.v1')||'[]'))
  const checkClock=await p.evaluate(async()=>{
    const api=(await WebAssembly.instantiate(await (await fetch('experiments/tidebook/time.wasm')).arrayBuffer())).instance.exports
    api.__wasm_call_ctors()
    return [api.shoot(0n,0n),api.shoot(90n,0n),api.shoot(315576000n,3600n),
      api.bloom(0n,0n,0),api.bloom(0n,90n,6),api.bloom(157788000n,90n,6)]
  })
  assert.deepEqual(checkClock,[0,1501,10000,0,5000,10000])
  const pixels=(t,list,x=0,y=0,step=68800/1290)=>p.evaluate(({t,list,x,y,step})=>{
    const gl=canvas.getContext('webgl2')
    draw(t,[x,y,step],list)
    const v=new Uint8Array(canvas.width*canvas.height*4)
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,v)
    let hash=0
    for(let i=0;i<v.length;i+=4)hash=Math.imul(hash^v[i]^v[i+1]<<8^v[i+2]<<16,16777619)
    if(gl.getError())throw Error('WebGL read failed')
    return hash
  },{t,list,x,y,step})
  const t=await p.evaluate(()=>opened)
  assert.deepEqual(await state(),[])
  const empty=await pixels(t,[])
  assert.notEqual(empty,await pixels(t+3,[]))
  assert.equal(empty,await pixels(t,[]))
  const waterFrames=await p.evaluate(({held,inject})=>{
    const gl=canvas.getContext('webgl2')
    bay.scrub(held,1036)
    const frame=time=>{
      draw(time,[0,0,68800/canvas.width],[])
      const x=Math.floor(canvas.width*.33),y=Math.floor(canvas.height*.035)
      const w=Math.floor(canvas.width*.34),h=Math.floor(canvas.height*.24)
      const data=new Uint8Array(w*h*4)
      gl.readPixels(x,y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
      let hash=0
      for(let i=0;i<data.length;i+=4)hash=Math.imul(hash^data[i]^data[i+1]<<8^data[i+2]<<16,16777619)
      return hash
    }
    return [frame(held),frame(held),frame(inject?held:held+37)]
  },{held:t,inject:process.argv.includes('--water-inject')})
  assert.equal(waterFrames[0],waterFrames[1],'water reflection is nondeterministic at fixed time')
  assert.notEqual(waterFrames[0],waterFrames[2],'water layering stopped responding to the tide')
  await shot('bay')
  if(process.env.WATER_ONLY){
    await p.evaluate(()=>focus(W/canvas.width,34000,21500))
    await shot('water-close')
    console.log('Water reflection is stable at fixed time and changes with the tide')
    return
  }
  await p.selectOption('#pace','0')
  await p.locator('#scrub').fill('359')
  assert.equal(await p.locator('#clock').textContent(),'05:59')
  assert(await p.evaluate(()=>bay.at(held)===bay.at(held+300)))
  await p.click('#liveTime')
  assert(await p.evaluate(()=>bay.at(held)===held&&bay.rate()===1))
  const daylight=await p.evaluate(()=>{
    const gl=canvas.getContext('webgl2'),v=new Uint8Array(21*21*4)
    bay.scrub(held,720)
    return ['clear','storm','flurry'].map(weather=>{
      $('weather').value=weather
      draw(held,[0,0,68800/canvas.width],[])
      gl.readPixels(Math.round(.365*canvas.width)-10,Math.round(.85*canvas.height)-10,21,21,gl.RGBA,gl.UNSIGNED_BYTE,v)
      let total=0
      for(let i=0;i<v.length;i+=4)total+=v[i]+v[i+1]+v[i+2]
      return total/(21*21*3)
    })
  })
  assert(daylight[0]>daylight[2]+20&&daylight[2]>daylight[1]+20,'noon cloud deck lost: '+daylight)
  const variants=new Set()
  for(const [name,minute,weather] of [['night',0,'clear'],['storm',820,'storm'],['day',720,'breeze'],['snow',720,'flurry'],['dawn',390,'breeze'],['clear',720,'clear']]){
    await p.selectOption('#weather',weather)
    await p.evaluate(m=>{bay.scrub(held,m);paint()},minute)
    variants.add(await pixels(t,[]))
    await shot(name)
  }
  assert.equal(variants.size,6)
  await p.selectOption('#weather','clear')
  await p.evaluate(()=>{bay.scrub(held,1036);paint()})
  await p.click('#plant');await p.locator('canvas').click({position:{x:593,y:445}})
  const seed=await state()
  assert.equal(seed.length,1)
  await p.selectOption('#future','315576000')
  await shot('grown')
  assert.deepEqual(await state(),seed)
  assert(await p.locator('#plant').isDisabled())
  const mature=await pixels(t+315576000,seed)
  const elsewhere=[{...seed[0],x:42719}]
  assert.notEqual(mature,await pixels(t+315576000,process.argv.includes('--inject')?seed:elsewhere),'placement lost')
  assert.notEqual(mature,await pixels(t+315576000,[{...seed[0],visits:5,care:1800}]),'care lost')
  assert.notEqual(await pixels(t,[],44000,11000,1),await pixels(t,[],44001,11000,1),'native detail lost')
  const overlap=await p.evaluate(({t,seed})=>{
    const gl=canvas.getContext('webgl2')
    const tile=(x,y)=>{
      draw(t,[x,y,1],seed)
      const b=new Uint8Array(128*128*4)
      gl.readPixels(54200-x,canvas.height-(8100-y)-128,128,128,gl.RGBA,gl.UNSIGNED_BYTE,b)
      return b
    }
    const a=tile(54000,7900),b=tile(53867,7941)
    return a.every((v,i)=>v===b[i])
  },{t,seed})
  assert(overlap,'same site differs under panning')
  for(const name of ['range','shore','village','study']){
    await p.selectOption('#detail',name)
    await shot(name)
  }
  if(process.env.LEAN){
    // The procedural gallery has its own geometry and no archive plate.
    const contrast=await p.evaluate(t=>{
      focus(26,54800,3650)
      draw(t,camera(),[])
      const [left,top,step]=camera(),gl=canvas.getContext('webgl2')
      const sample=(panel,x)=>{
        const wx=20*(2740+1.16*(25*panel+13-80+x)),wy=20*(565-1.16*(4*74+35.5))
        const rgba=new Uint8Array(4)
        gl.readPixels(Math.floor((wx-left)/step),canvas.height-1-Math.floor((wy-top)/step),1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        return rgba[0]+rgba[1]+rgba[2]
      }
      return [1,2,3,4].map(i=>sample(i,6)-sample(i,-1.7))
    },t)
    assert(Math.max(...contrast)>100,'procedural gallery reader missing: '+contrast)
  }else{
    const glassProbe=await p.evaluate(t=>{
      draw(t,camera(),[])
      const [left,top,step]=camera(),gl=canvas.getContext('webgl2')
      const sample=(qx,qy)=>{
        const vx=1225.4+qx,vy=235.-qy-.087*qx
        const wx=36400.+vx*32400./1774.,wy=1080.+vy*16200./887.
        const x=Math.floor((wx-left)/step),y=Math.floor((wy-top)/step)
        const rgba=new Uint8Array(4)
        gl.readPixels(x,canvas.height-y-1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        return rgba
      }
      const qx=13.,qy=1.+.30*qx,a=sample(qx,qy),b=sample(qx,qy-2.)
      return {delta:a.reduce((sum,value,i)=>sum+Math.abs(value-b[i]),0),a:[...a],b:[...b]}
    },t)
    assert(glassProbe.delta>4,'inhabited study glass reflection missing: '+JSON.stringify(glassProbe))
    const readerGlass=await p.evaluate(t=>{
      draw(t,camera(),[])
      const [left,top,step]=camera(),gl=canvas.getContext('webgl2')
      const sample=(qx,qy)=>{
        const vx=1225.4+qx,vy=235.-qy-.087*qx
        const wx=36400.+vx*32400./1774.,wy=1080.+vy*16200./887.
        const x=Math.floor((wx-left)/step),y=Math.floor((wy-top)/step),rgba=new Uint8Array(4)
        gl.readPixels(x,canvas.height-y-1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        return [...rgba]
      }
      return {face:sample(23.,7.5),pane:sample(23.,10.)}
    },t)
    const faceLuma=readerGlass.face[0]+readerGlass.face[1]+readerGlass.face[2]
    const paneLuma=readerGlass.pane[0]+readerGlass.pane[1]+readerGlass.pane[2]
    assert(faceLuma<280,'glass reflection cut across the reader: '+JSON.stringify(readerGlass))
    assert(paneLuma>400,'reader mask overpainted the adjacent glass: '+JSON.stringify(readerGlass))
    for(const [name,x,y] of [['face',12720,22140],['reader',59090,5370],['grove',27400,15900],['rock',37200,13400]]){
      await p.evaluate(([x,y])=>focus(W/canvas.width,x,y),[x,y])
      assert.equal(await p.evaluate(()=>camera()[2]),1)
      await shot(name)
    }
  }
  await p.click('#town');await shot('town')
  await p.click('#tree');await shot('tree')
  await p.reload()
  await p.waitForSelector('canvas[data-ready]')
  assert.deepEqual(await state(),seed)
  await p.evaluate(()=>{lights[0].last-=44713;lights[0].born-=44713;save()})
  await p.click('#play')
  await p.waitForFunction(()=>lights[0].visits===1&&lights[0].care>0)
  await p.click('#play')
  await p.click('#about')
  p.once('dialog',d=>d.accept())
  await p.click('#clear')
  assert.deepEqual(await state(),[])
  await p.setViewportSize({width:360,height:720})
  await p.waitForFunction(()=>canvas.width===688)
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
  await p.click('#near')
  await p.click('#fit')
  assert.equal(await p.evaluate(()=>zoom),1)
  console.log('Blood clocks, native detail, history, attention, return, preview and reset passed')
 }finally{await b.close()}
})()
