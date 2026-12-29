const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pp-gallery-'))
const {assets,player,style}=require('./build.cjs')(root)
const inject=process.argv.includes('--overflow')
if(inject){
  const shader=path.join(root,assets.plate)
  fs.writeFileSync(shader,fs.readFileSync(shader,'utf8')
    .replace('(drift<0 ? extent%d : extent)','extent')
    .replace('if(drift<0)grid+=','if(false)grid+='))
}
const base='https://static.test/paintings/views/'
const policy=fs.readFileSync(path.join(__dirname,'headers.txt'),'utf8').split('\n')[1].split(': ')[1]
async function check(browser,id){
  const p=await browser.newPage({reducedMotion:'reduce',viewport:{width:688,height:540}})
  const files=[],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  let sealed=false
  await p.route('**/*',route=>{
    const url=new URL(route.request().url())
    const file=path.basename(url.pathname) === 'views'?'index.html':path.basename(url.pathname)
    files.push(file)
    if(sealed||!url.href.startsWith(base)||!fs.existsSync(path.join(root,file)))return route.abort()
    return route.fulfill({path:path.join(root,file),headers:{'Content-Security-Policy':policy}})
  })
  await p.goto(base+'?scene='+id)
  await p.waitForFunction(()=>document.querySelector('output').textContent!=='Loading painting…',null,{timeout:10000})
  const status=await p.locator('output').innerText()
  assert.match(status,/blood ·/i)
  const expected=['index.html',style,player,...(id==='light'?[assets.light,assets.runtime]:[assets.plate,assets.blood])].sort()
  assert.deepEqual([...files].sort(),expected)
  const total=files.reduce((sum,file)=>sum+fs.statSync(path.join(root,file)).size,0)
  const canvas=p.locator('canvas')
  const fit=await canvas.screenshot()
  await p.click('#detail')
  assert(!fit.equals(await canvas.screenshot()))
  await p.click('#fit')
  assert(fit.equals(await canvas.screenshot()))
  const evidence=await p.evaluate(async id=>{
    const c=document.createElement('canvas')
    c.width=344;c.height=144
    const device=await openView(c,id)
    const {gl,width,height}=device
    function read(t,x,y,w,h){
      device.draw(t,x,y,w,h)
      const out=new Uint8Array(c.width*c.height*4)
      gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,out)
      if(gl.getError()!==gl.NO_ERROR)throw Error('GPU readback failed')
      return out
    }
    const a=read(0,0,0,width,height)
    const b=read(117,0,0,width,height)
    const late=read(0,0,0,width,height)
    const edge=read(0,width-344,height-144,344,144)
    let invalid=0
    for(const args of [[-1,0,0,43,18],[0,width-1,0,43,18],[0,0,0,0,0],[0,0,0,43,19]]){
      try{device.draw(...args)}catch{invalid++}
    }
    if(id==='field'){
      // Last output pixel of the full overview, then the same location at 1:1.
      // (2*3439+1)*3440000 overflows an int32 before the division.
      c.width=3440;c.height=1440
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(3439,0,1,1)
      device.draw(0,0,0,width,height)
      const sample=new Uint8Array(4)
      gl.readPixels(3439,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sample)
      gl.disable(gl.SCISSOR_TEST)
      c.width=43;c.height=18
      const native=read(0,width-500,height-500,43,18)
      if(!sample.every((v,i)=>native[17*43*4+i]===v)||sample[3]!==255)
        throw Error('Terapixel centre sample differs')
    }
    if(id==='light'){
      const ref=document.createElement('canvas')
      ref.width=1720;ref.height=720
      const cpu=await painting(await (await fetch(assets.light)).blob(),ref,false,assets.runtime)
      cpu.draw(0)
      const pixels=cpu.ctx.getImageData(width-344,height-144,344,144).data
      for(let y=0;y<144;y++)for(let x=0;x<344*4;x++)
        if(pixels[y*344*4+x]!==edge[(143-y)*344*4+x])throw Error('CPU crop differs')
    }
    return {invalid,changed:a.some((v,i)=>v!==b[i]),repeat:a.every((v,i)=>v===late[i]),edge:new Set(edge).size}
  },id)
  assert.equal(evidence.invalid,4)
  assert(evidence.changed&&evidence.repeat&&evidence.edge>5)
  const count=files.length
  sealed=true
  await p.context().setOffline(true)
  await p.click('#detail')
  await canvas.press('ArrowRight')
  const held=await canvas.screenshot()
  await p.click('#play')
  await p.waitForTimeout(500)
  await p.click('#play')
  assert(!held.equals(await canvas.screenshot()))
  assert.equal(files.length,count)
  assert.deepEqual(errors,[])
  console.log(id,total,'cold asset bytes',evidence,'offline playback OK')
  await p.close()
}
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 try{for(const id of inject?['field']:['mail','field','light'])await check(b,id)}
 finally{await b.close();fs.rmSync(root,{recursive:true})}
})()
