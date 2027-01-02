// A painting larger than 1720 × 720 in the real embed element.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {buildLayers} from './build.mjs'
import {packMedia} from './media/index.mjs'
import {compileProgram} from '../experiments/living/lifeblood/painting-file.mjs'
import {render} from '../experiments/living/render.mjs'
import {sample} from '../experiments/living/drivers.mjs'

const dir=mkdtempSync(join(tmpdir(),'large-embed-')),drivers=[{id:'walk',seconds:[1,1],offset:[0,1]}]
const painting=(width,height)=>({version:2,id:'big',width,height,clocks:[{id:'walk'}],events:[],layers:[
  {kind:'plate',id:'sky',rect:[0,0,width,height],color:'#102030'},
  {kind:'pose',id:'walker',clock:'walk',rect:[0,0,90,60],color:'#f0c060',path:Array.from({length:6},(_,i)=>[i*100,i*90])}]})
const types={html:'text/html',mjs:'text/javascript',wasm:'application/wasm'}
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://x').pathname
  if(path==='/')return res.setHeader('content-type','text/html').end('<!doctype html><title>Large</title><body>')
  try{res.setHeader('content-type',types[path.split('.').at(-1)]??'application/octet-stream').end(readFileSync(join(dir,path)))}
  catch{res.writeHead(404).end()}
})
// web/index.html: fit, zoom, pan by keys and pointer, and stay idle when paused.
async function player(browser,program){
  const root=new URL('..',import.meta.url).pathname
  const site=createServer((req,res)=>{
    const path=new URL(req.url,'http://x').pathname
    try{res.setHeader('content-type',types[path.split('.').at(-1)]??(path.endsWith('.js')?'text/javascript':'application/octet-stream'))
      .end(readFileSync(join(root,path)))}
    catch{res.writeHead(404).end()}
  })
  site.listen(0,'127.0.0.1');await once(site,'listening')
  try{
    const page=await browser.newPage({viewport:{width:800,height:600},reducedMotion:'reduce'}),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{
      const put=CanvasRenderingContext2D.prototype.putImageData
      window.uploads=0
      CanvasRenderingContext2D.prototype.putImageData=function(...args){window.uploads++;return put.apply(this,args)}
    })
    await page.goto('http://127.0.0.1:'+site.address().port+'/web/index.html')
    await page.locator('#play:enabled').waitFor()
    await page.locator('input[type=file]').setInputFiles({name:'street.phasepaint',mimeType:'application/gzip',buffer:gzipSync(program)})
    await page.locator('canvas.large').waitFor()
    const size=()=>page.evaluate(()=>{const c=document.querySelector('canvas');return [c.width,c.height]})
    const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    const shot=()=>page.evaluate(()=>document.querySelector('canvas').toDataURL())
    assert.deepEqual(await size(),[800,4],'fitted')
    for(let i=0;i<20;i++)await page.keyboard.press('+')
    await settle()
    assert.deepEqual(await size(),[800,600],'zoomed')
    // Zooming about the window's corner keeps that point of the painting there.
    await page.keyboard.press('0');await page.mouse.move(0,0);await page.mouse.wheel(0,-6000)
    await settle()
    // The top left of the street holds the walker's first pose.
    const corner=await page.evaluate(()=>Array.from(document.querySelector('canvas').getContext('2d').getImageData(0,0,1,1).data))
    assert.deepEqual(corner,[240,192,96,255],'the walker in the corner')
    const held=await shot()
    for(let i=0;i<10;i++)await page.keyboard.press('Shift+ArrowRight')
    await settle()
    assert.notEqual(await shot(),held,'arrows pan')
    await page.mouse.move(100,300);await page.mouse.down();await page.mouse.move(700,300);await page.mouse.up()
    await page.mouse.wheel(0,-300)
    await settle()
    const before=await page.evaluate(()=>window.uploads)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(()=>window.uploads),before,'a paused view draws nothing')
    await page.keyboard.press('0');await settle()
    assert.deepEqual(await size(),[800,4],'fit again')
    await page.keyboard.press('+');await page.locator('#fit').click();await settle()
    assert.deepEqual(await size(),[800,4],'the Fit button')
    // Two fingers moving apart zoom in.
    const touch=await page.context().newCDPSession(page)
    const fingers=(type,gap)=>touch.send('Input.dispatchTouchEvent',{type,
      touchPoints:type==='touchEnd'?[]:[{x:400-gap,y:300,id:1},{x:400+gap,y:300,id:2}]})
    await fingers('touchStart',50);await fingers('touchMove',100);await fingers('touchMove',200);await fingers('touchEnd')
    await settle()
    assert.ok((await size())[1]>=12,'pinched to '+await size())
    await page.locator('canvas').press(' ')
    assert.equal(await page.locator('#play').textContent(),'Pause')
    // A painting on a full-colour background opens in the same player.
    const vectors=join(root,'assurance/composite/'),{files}=JSON.parse(readFileSync(vectors+'vectors.json'))
    execFileSync('python3',[vectors+'vectors.py','write',join(dir,'composite')])
    await page.reload() // Paused at the first sample.
    await page.locator('#play:enabled').waitFor()
    await page.locator('input[type=file]').setInputFiles(join(dir,'composite/crowd.phasepaint'))
    await page.waitForFunction(()=>document.querySelector('canvas').width===97)
    await settle()
    const pixels=await page.evaluate(()=>{
      const c=document.querySelector('canvas')
      return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
    })
    assert.equal(createHash('sha256').update(Uint8Array.from(pixels)).digest('hex'),files.crowd.views[0].rgba,'composite pixels')
    assert.deepEqual(errors,[])
    await page.close()
  }finally{site.close()}
}
let browser
try{
  buildLayers(dir)
  const scenes={wide:painting(1920,1080),tall:painting(1080,1920)}
  for(const [name,scene] of Object.entries(scenes))
    writeFileSync(join(dir,name+'.pp'),await packMedia(gzipSync(compileProgram(scene,{drivers,hz:12})),{title:name,clocks:['walk']}))
  server.listen(0,'127.0.0.1');await once(server,'listening')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  // Too large to show cell for cell: the element fits it.
  const street=painting(200000,900),area=painting(65537,65535)
  for(const [name,scene,size] of [['street',street,[900,4]],['area',area,[900,900]]]){
    writeFileSync(join(dir,name+'.pp'),await packMedia(gzipSync(compileProgram(scene,{drivers,hz:12})),{title:name,clocks:['walk']}))
    for(const attributes of [{},{updates:'auto'},{portable:'',quality:'responsive'}]){
      const page=await browser.newPage({viewport:{width:900,height:900}}),errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      await page.goto('http://127.0.0.1:'+server.address().port+'/')
      const shown=await page.evaluate(async([name,attributes])=>{
        await import('/element.mjs')
        const el=document.createElement('phase-paint')
        for(const [k,v] of Object.entries({src:'/'+name+'.pp',autoplay:'',...attributes}))el.setAttribute(k,v)
        let failure
        el.addEventListener('error',e=>{failure=String(e.detail?.message??'error')})
        document.body.append(el)
        for(let i=0;i<300&&!failure;i++){
          await new Promise(requestAnimationFrame)
          const c=el.querySelector('canvas')
          if(c&&c.width!==300&&c.getContext('2d').getImageData(0,0,1,1).data[3])break
        }
        if(failure)throw Error(failure)
        const c=el.querySelector('canvas')
        return {width:c.width,height:c.height,first:Array.from(c.getContext('2d').getImageData(c.width>>1,0,1,1).data)}
      },[name,attributes])
      const label=name+' '+JSON.stringify(attributes)
      assert.deepEqual([shown.width,shown.height],size,label)
      assert.deepEqual(shown.first,[16,32,48,255],label)
      assert.deepEqual(errors,[],label)
      await page.close()
    }
  }
  await player(browser,compileProgram(street,{drivers,hz:12}))
  await Promise.all(Object.entries(scenes).flatMap(([name,scene])=>[{},{portable:''},{portable:'',quality:'responsive'}].map(async attributes=>{
    const page=await browser.newPage({viewport:{width:900,height:900}}),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto('http://127.0.0.1:'+server.address().port+'/')
    const shown=await page.evaluate(async([name,attributes])=>{
      await import('/element.mjs')
      const el=document.createElement('phase-paint')
      for(const [k,v] of Object.entries({src:'/'+name+'.pp',...attributes}))el.setAttribute(k,v)
      let failure
      el.addEventListener('error',e=>{failure=String(e.detail?.message??e.error?.message??'error')})
      document.body.append(el)
      const canvas=()=>el.shadowRoot?.querySelector('canvas')??el.querySelector('canvas')
      for(let i=0;i<300&&!failure;i++){
        await new Promise(requestAnimationFrame)
        const c=canvas()
        if(c&&c.width!==300&&c.getContext('2d')?.getImageData(0,0,1,1).data[3])break
      }
      if(failure)throw Error(failure)
      const c=canvas(),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return {width:c.width,height:c.height,pixels:Array.from(new Uint32Array(p.buffer).filter((v,i)=>i%97===0))}
    },[name,attributes])
    const label=name+' '+JSON.stringify(attributes)
    if(attributes.quality)assert.ok(shown.width<scene.width&&shown.height<=1440,label)
    else{
      assert.deepEqual([shown.width,shown.height],[scene.width,scene.height],label)
      const frames=Array.from({length:12},(_,t)=>new Uint32Array(Uint8Array.from(render(scene,sample(scene,t,drivers,12))).buffer).filter((v,i)=>i%97===0))
      assert.ok(frames.some(f=>f.every((v,i)=>v===shown.pixels[i])),label+' shows no frame of the painting')
    }
    assert.deepEqual(errors,[],label)
  })))
  console.log('Large paintings play in the embed element at their own size')
}finally{await browser?.close();server.close();rmSync(dir,{recursive:true})}
