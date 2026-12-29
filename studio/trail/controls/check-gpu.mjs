import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const base=process.argv[2]
const mode=process.argv.includes('--resident')?'resident':'1'
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:['--enable-gpu','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist']})
try{
  const pages=[],errors=[]
  for(const accelerated of [false,true]){
    const p=await browser.newPage({reducedMotion:'reduce'})
    p.setDefaultTimeout(12000)
    pages.push(p)
    p.on('pageerror',err=>errors.push(String(err)))
    await p.goto(base+(accelerated?'?gpu='+mode:'')+'#v2.28c747d7.3599,5,617,6')
    await p.waitForFunction(()=>!document.querySelector('fieldset').disabled||document.querySelector('output').textContent.startsWith('Still'))
    assert.equal(await p.locator('fieldset').isDisabled(),false,await p.locator('output').textContent())
    await p.context().setOffline(true)
  }
  const gpu=pages[1]
  async function check(webgl=true){
    assert.equal(await gpu.locator('#accelerated:visible').count(),Number(webgl))
    const [a,b]=await Promise.all(pages.map(page=>page.evaluate(async()=>{
      const layer=document.querySelector('#accelerated')
      const canvas=layer&&layer.style.visibility==='visible'?layer:document.querySelector('canvas')
      const tmp=new OffscreenCanvas(canvas.width,canvas.height)
      const ctx=tmp.getContext('2d')
      ctx.drawImage(canvas,0,0)
      const bytes=ctx.getImageData(0,0,canvas.width,canvas.height).data
      return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex()
    })))
    assert.equal(a,b)
  }
  await check()
  for(const go of [p=>p.fill('#seek','0'),p=>p.locator('.lamp').first().click(),
    p=>p.locator('.plane').nth(1).click(),p=>p.fill('#seek','3221')]){
    await Promise.all(pages.map(go))
    await check()
  }
  const renderer=await gpu.evaluate(()=>{
    const gl=document.querySelector('#accelerated').getContext('webgl2')
    const name=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    window.ext=gl.getExtension('WEBGL_lose_context')
    window.ext.loseContext()
    return name
  })
  await gpu.waitForFunction(()=>document.querySelector('#accelerated').style.visibility==='hidden')
  await check(false)
  await Promise.all(pages.map(p=>p.fill('#seek','2880')))
  await check(false)
  await gpu.evaluate(()=>window.ext.restoreContext())
  await gpu.waitForSelector('#accelerated:visible')
  await check()
  await Promise.all(pages.map(p=>p.fill('#seek','2881')))
  await check()
  await gpu.context().setOffline(false)
  await gpu.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind==='webgl2'?null:get.call(this,kind,...args)
    }
  })
  await gpu.goto(base+'?gpu='+mode+'&denied=1#v2.28c747d7.2881,7,617,14')
  await gpu.waitForFunction(()=>!document.querySelector('fieldset').disabled)
  await check(false)
  assert.deepEqual(errors,[])
  console.log(renderer,'matched Canvas through offline edits, context loss, restoration and unsupported WebGL2')
}finally{await browser.close()}
