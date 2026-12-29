import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [coverage,rain,fire,mode='resident']=process.argv.slice(2)
assert(['resident','fit'].includes(mode))
function centreSample(raw,width,height){
  if(width===3840&&height===2160)return raw
  const out=Buffer.alloc(width*height*4)
  for(let y=0;y<height;y++){
    const sy=Math.floor((2*y+1)*2160/(2*height))
    for(let x=0;x<width;x++){
      const sx=Math.floor((2*x+1)*3840/(2*width))
      out.writeUInt32LE(raw.readUInt32LE(4*(sy*3840+sx)),4*(y*width+x))
    }
  }
  return out
}
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:['--enable-gpu','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist']})
try{
  for(const [name,url] of [['rainlight',rain],['coalglow',fire]]){
    const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:320,height:780}})
    page.setDefaultTimeout(15000)
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(String(e)))
    page.on('request',req=>requests.push(req.url()))
    const visible=page.locator('canvas:visible')
    async function check(n){
      await page.locator('input').fill(String(n))
      const expected=execFileSync('sdk/tiles/render',[join(coverage,name),String(n),'1'],{maxBuffer:34000000})
      const [width,height,hash]=await visible.evaluate(async canvas=>{
        const tmp=new OffscreenCanvas(canvas.width,canvas.height)
        const ctx=tmp.getContext('2d')
        ctx.drawImage(canvas,0,0)
        return [canvas.width,canvas.height,new Uint8Array(await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,canvas.width,canvas.height).data)).toHex()]
      })
      assert.equal(hash,createHash('sha256').update(centreSample(expected,width,height)).digest('hex'),name+'/'+n+' at '+width+'×'+height)
      if(mode==='resident'||!(await visible.getAttribute('data-backend')))assert.equal(width,3840)
    }
    await page.goto(url+'?gpu='+mode)
    await page.waitForSelector('canvas[data-quality=base]')
    assert(!requests.some(r=>r.endsWith('resident.mjs')))
    await page.locator('input').fill('617')
    await page.getByText('Load 4K',{exact:true}).click()
    await page.waitForSelector('canvas[data-backend=resident]:visible')
    const fallbackSize=()=>page.locator('canvas:not([data-backend])').evaluate(c=>[c.width,c.height])
    assert.deepEqual(await fallbackSize(),[0,0])
    const bytes=Number(await visible.getAttribute('data-geometry'))
    assert(bytes>0)
    const count=requests.length
    await page.context().setOffline(true)
    await check(617)
    if(mode==='fit'){
      for(const [viewport,width] of [[320,336],[1020,960],[1366,1296],[2040,1920],[4200,3840],[320,336]]){
        await page.setViewportSize({width:viewport,height:Math.max(780,viewport)})
        await page.waitForFunction(w=>document.querySelector('[data-backend=resident]').width===w,width)
        await check(617)
        await check(618)
      }
    }
    await check(3599)
    await page.click('#full')
    await page.waitForFunction(()=>!!document.fullscreenElement)
    if(mode==='fit'){
      await page.waitForFunction(()=>document.fullscreenElement.width===1392)
      await check(3599)
    }
    await page.keyboard.press('f')
    assert(await visible.evaluate(el=>el.classList.contains('alternate')))
    await page.evaluate(()=>document.exitFullscreen())
    await check(0)
    await visible.evaluate(el=>{
      window.ext=el.getContext('webgl2').getExtension('WEBGL_lose_context')
      window.ext.loseContext()
    })
    await page.waitForSelector('canvas:not([data-backend]):visible')
    await check(1980)
    await page.evaluate(()=>window.ext.restoreContext())
    await page.waitForSelector('canvas[data-backend=resident]:visible')
    await check(1980)
    assert.deepEqual(await fallbackSize(),[0,0])
    await check(1981)
    assert.equal(requests.length,count)
    await page.context().setOffline(false)
    await page.route('**/resident.mjs',route=>route.abort())
    await page.reload()
    await page.getByText('Load 4K',{exact:true}).click()
    await page.waitForSelector('canvas[data-quality=uhd]:visible')
    assert.equal(await visible.getAttribute('data-backend'),null)
    await check(600)
    assert.deepEqual(errors,[])
    console.log(name,bytes,'bytes. Progressive switch, fullscreen, offline seeks, loss, restoration and missing module matched native')
    await page.close()
  }
}finally{await browser.close()}
