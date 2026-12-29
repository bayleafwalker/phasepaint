import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const {manifest,pin,cacheBytes,step,totals,stops,lookahead,flow,sha256}=JSON.parse(readFileSync(0,'utf8'))
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1800,height:800},deviceScaleFactor:1})
  await page.goto(process.argv[2])
  await page.evaluate(async({manifest,pin,cacheBytes})=>{
    const {openPages}=await import('/blood-native/transport/pages.mjs')
    const {presenter}=await import('/blood-native/transport/present.mjs')
    const wasm=await (await fetch('/experiments/living/lifeblood/life.wasm')).arrayBuffer()
    const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false})
    const present=presenter(canvas)
    const calls=[],put=ctx.putImageData.bind(ctx)
    ctx.putImageData=(...args)=>{
      put(...args)
      calls.push(args.slice(3))
    }
    // Prove unchanged and sparse updates independently of route content.
    const fixture=new Uint8ClampedArray(24).fill(255)
    present(fixture,3,2)
    present(fixture,3,2)
    fixture[16]=0
    present(fixture,3,2)
    if(JSON.stringify(calls)!=='[[0,0,3,2],[1,1,1,1]]')throw Error('Sparse upload failed')
    canvas.dispatchEvent(new Event('contextrestored'))
    calls.length=0
    let reader
    window.counts=()=>({bytes:reader?.bytes??0,requests:reader?.requestCount??0,
      decoded:reader?.decodedBytes??0,repeated:reader?.refetchBytes??0,
      repeatDecoded:reader?.repeatDecodedBytes??0,evictions:reader?.evictions??0})
    window.paint=async({sample,rect,visible,future,phases})=>{
      canvas.hidden=!visible
      if(!visible)return []
      reader??=await openPages(wasm,manifest,pin,{cacheBytes})
      const t=BigInt(sample)
      const view=await reader.prepare(phases?{phases:[phases],futurePhases:future}:
        {ticks:[t],futureTicks:future.map(BigInt)})
      present(phases?view.drawPhases(phases):view.draw(t),view.width,view.height,rect)
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      return calls.splice(0)
    }
  },{manifest,pin,cacheBytes})
  const canvas=page.locator('canvas')
  const observed=[]
  for(const [index,stop] of stops.entries()){
    stop.future=lookahead?stops.slice(index+1).filter(s=>s.visible).map(s=>s.phases??s.sample):[]
    const calls=await page.evaluate(s=>window.paint(s),stop)
    const bytes=calls.reduce((n,[,,w,h])=>n+4*w*h,0)
    assert.equal(bytes,stop.upload,'submitted RGBA rectangle')
    const record={sample:stop.sample,calls,bytes}
    if(stop.visible){
      const png=await canvas.screenshot()
      const hash=await page.evaluate(async png=>{
        const bitmap=await createImageBitmap(new Blob([Uint8Array.fromBase64(png)],{type:'image/png'}))
        const {width:w,height:h}=bitmap
        const ctx=new OffscreenCanvas(w,h).getContext('2d')
        ctx.drawImage(bitmap,0,0)
        bitmap.close()
        const rgba=ctx.getImageData(0,0,w,h).data
        return new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)).toHex()
      },png.toString('base64'))
      assert.equal(hash,stop.sha256,'native crop vs Chromium screenshot')
      record.sha256=hash
    }else assert(await canvas.isHidden())
    observed.push(record)
  }
  const counts=await page.evaluate(()=>window.counts())
  for(const [key,value] of Object.entries(counts))assert.equal(value,totals[key],key)
  console.log(JSON.stringify({version:browser.version(),gpu:false,step,cacheBytes,lookahead,flow,sha256,counts,
    submittedRGBA:observed.reduce((n,r)=>n+r.bytes,0),stops:observed},null,2))
}finally{await browser.close()}
