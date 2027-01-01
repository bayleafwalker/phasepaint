const assert=require('node:assert/strict')
const {chromium}=require('playwright')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME})
 try{
  const page=await browser.newPage({viewport:{width:3440,height:1440},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.setDefaultTimeout(6000)
  let missing=new Set()
  await page.route('**/*',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    if(!['player.js','scenes.js','scene.js','palette.js','wasm.js','blood.wasm','rust.wasm','demo.png','demo.js','index.html'].includes(name)||missing.has(name))
      return route.fulfill({status:404})
    return route.fulfill({path:name})
  })
  for(const [name,files] of [['js',['blood.wasm','rust.wasm']],['rust',['blood.wasm']],['blood',[]]]){
    missing=new Set(files)
    await page.goto('http://scene.test/index.html')
    await page.waitForSelector('canvas[data-engine="'+name+'"]')
    await page.waitForFunction(()=>state.visible)
    assert.equal(await page.evaluate(()=>running(state)),false)
    await page.locator('button').click()
    await page.waitForFunction(()=>state.tick>0)
    await page.locator('button').click()
    assert.equal(await page.evaluate(()=>running(state)),false)
  }
  await page.keyboard.press('s')
  assert.match(await page.locator('#stats').innerText(),/idle/)
  await page.locator('button').click()
  await page.waitForFunction(()=>document.querySelector('#stats').textContent.includes('draw FPS'))
  await page.locator('button').click()
  assert.match(await page.locator('#stats').innerText(),/idle/)
  await page.keyboard.press('F3')
  assert(await page.locator('#stats').isHidden())
  await page.evaluate(async inject=>{
    const engines=await Promise.all(['js','blood','rust'].map(name=>kernel(name)))
    if(engines.map(e=>e.name).join()!=='js,blood,rust')throw Error('Missing backend')
    const image=new Image()
    image.src='demo.png'
    await image.decode()
    const samples=engines.map(engine=>{
      const c=new OffscreenCanvas(1720,720).getContext('2d',{willReadFrequently:true})
      c.drawImage(image,0,0)
      return {c,draw:compile(c,'demo',engine)}
    })
    let first,last
    for(let i=0;i<=384;i++){
      const [a,b,c]=samples.map(s=>{
        s.draw(i)
        return new Uint32Array(s.c.getImageData(0,0,1720,720).data.buffer)
      })
      if(inject && i===1)b[0]^=1
      let changes=0
      for(let j=0;j<a.length;j++){
        if(a[j]!==b[j] || b[j]!==c[j])throw Error('mismatch '+i+' '+j)
        if(i===384 && a[j]!==first[j])throw Error('seam mismatch')
        if(last && last[j]!==a[j])changes++
      }
      if(!i)first=a
      else if(!changes)throw Error('stalled frame '+i)
      last=a
    }
  },process.argv.includes('--inject-fault'))
  assert.deepEqual(errors,[])
  console.log('Three backends matched at every pixel on all 384 ticks and the wrap.')
 }finally{await browser.close()}
})()
