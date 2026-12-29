// Alternate full and packed submissions. Read back outside the submit timer.
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const fence=process.argv.includes('--sync-each')
const compact=process.argv.includes('--compact')
const cache=process.argv.includes('--compare-cache')
const direct=cache||process.argv.includes('--resident')
const hardware=process.argv.includes('--hardware')
const browser=await chromium.launch({executablePath:process.env.CHROME,args:hardware?
  ['--enable-gpu','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist']:
  ['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  const src=resolve(process.argv[2],'site')
  const files={
    'resident.mjs':'sdk/tiles/resident.mjs','core.mjs':'sdk/core.mjs','host.mjs':'sdk/host.mjs','media/index.mjs':'sdk/media/index.mjs',
    'edition.mjs':'sdk/tiles/edition.mjs','scatter.mjs':'sdk/tiles/scatter.mjs',
    'program.mjs':'experiments/living/lifeblood/program.mjs','life.wasm':'experiments/living/lifeblood/life.wasm'
  }
  await page.route('**/*',route=>{
    const f=new URL(route.request().url()).pathname.slice(1)
    if(!f)return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    if(!Object.hasOwn(files,f)&&!/^([0-8]\.pp|edition\.pt|ground\.png)$/.test(f))return route.abort()
    return route.fulfill({path:resolve(files[f]??src+'/'+f)})
  })
  await page.goto('https://scatter.test/')
  const result=await page.evaluate(async ([hardware,direct,fence,guard,cache,compact])=>{
    const {openTiles,edition}=await import('./edition.mjs')
    const {open}=await import('./core.mjs')
    const {get}=await import('./host.mjs')
    const {scatter}=await import('./scatter.mjs')
    const wire=await get('edition.pt'),rain=edition(wire).ground
    const W=3840,H=2160
    const canvas=new OffscreenCanvas(W,H)
    const view=await openTiles(wire,{canvas:new OffscreenCanvas(W,H),get,open,patches:'batch'})
    const {w,h,tiles}=view
    const dest=cache?null:scatter(canvas,w,h)
    const second=new OffscreenCanvas(W,H)
    const {resident}=await import('./resident.mjs')
    if(direct&&!hardware){
      let rejected=false
      try{resident(second,tiles,{avoidSoftware:true}).close()}catch(e){rejected=/Software/.test(e.message)}
      if(!rejected)throw Error('Software backend was not detected')
      if(guard)return {guard:true}
    }
    const setup=[]
    function attach(surface,indexedBase){
      const start=performance.now()
      const instance=resident(surface,tiles,{indexedBase,compact:compact&&indexedBase})
      const gl=surface.getContext('webgl2')
      const loaded=performance.now()-start
      instance.draw({sample:0})
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
      setup.push({indexedBase,bytes:instance.bytes,loaded,first:performance.now()-start})
      return instance
    }
    const original=cache?attach(canvas,false):null
    const geometry=direct?attach(second,cache):null
    const packedGL=canvas.getContext('webgl2')
    const geoGL=direct?second.getContext('webgl2'):null
    let gl=packedGL
    const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    if(hardware&&/swiftshader|llvmpipe/i.test(renderer))throw Error(renderer)
    const image=new Uint8Array(W*H*4)
    function check(req){
      gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,image)
      if(gl.getError()!==0)throw Error('WebGL error')
      const screen=new Uint32Array(image.buffer)
      for(const [i,tile] of tiles.entries()){
        const cpu=new Uint32Array(tile.renderer.draw(req).buffer)
        for(let y=0;y<h;y++){
          const row=(H-1-y-Math.floor(i/3)*h)*W+i%3*w
          for(let x=0;x<w;x++)if(screen[row+x]!==cpu[y*w+x])
            throw Error('Mismatch '+[i,x,y,req.sample,screen[row+x],cpu[y*w+x]])
        }
      }
    }
    const stats=[]
    function submit(req,full){
      if((full&&direct)||cache){
        gl=full?geoGL:packedGL
        const {groundBytes,calls,spans}= (full?geometry:original).draw(req)
        return {bytes:groundBytes,calls,spans}
      }
      gl=packedGL
      let bytes=0,calls=0
      for(let i=0;i<9;i++){
        const r=tiles[i].renderer
        const batch=full?{dense:true,count:0,rgba:r.draw(req)}:r.patch(req)
        const n=dest.upload(i%3*w,Math.floor(i/3)*h,batch)
        bytes+=n
        if(n)calls++
      }
      return {bytes,calls}
    }
    for(const req of [{sample:3599},{sample:0},{sample:617,...(rain?{hidden:['shower'],phases:{walk:[31,3600]}}:{})}]){
      submit({sample:3598},false)
      submit(req,false)
      const idle=submit(req,false)
      if(idle.bytes||idle.calls)throw Error('Redundant upload')
      check(req)
      if(direct){
        submit(req,true)
        if(geometry.draw(req).changed)throw Error('Redundant geometry')
        check(req)
      }
    }
    for(let k=0;k<4;k++)for(const full of k%2?[true,false]:[false,true]){
      const start=k*853
      submit({sample:(start+3599)%3600},full)
      const pixel=new Uint8Array(4)
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      const t=performance.now()
      let bytes=0,calls=0,spans=0
      const frames=hardware?24:6
      for(let j=0;j<frames;j++){
        const n=submit({sample:start+j},full)
        if(fence)gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        bytes+=n.bytes
        calls+=n.calls
        spans+=n.spans??0
      }
      const elapsed=performance.now()-t
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      stats.push({full,spans:spans/frames,bytes:bytes/frames,calls:calls/frames,submit:elapsed/frames,sync:(performance.now()-t)/frames})
      check({sample:start+frames-1})
    }
    if(direct){
      if(rain){
        const req={sample:3599,hidden:['mist','drops'],phases:{walk:[1,3]}}
        const rect={x:w-1,y:h-1,width:1,height:1}
        tiles[0].renderer.updateGround(rect,new Uint8Array([33,88,2,255]))
        if(submit(req,true).bytes!==4)throw Error('Missing ground patch')
        check(req)
        for(const y of [0,1])tiles[0].renderer.updateGround({...rect,y},new Uint8Array([12,23,44,255]))
        if(submit(req,true).bytes!==4*w*h)throw Error('Missing intermediate edit')
        check(req)
      }
      if(cache&&!rain){
        const source=tiles[0].renderer.spanSource()
        const palette=Array.from({length:source.select().commands.length/3+1},(_,i)=>0xff000055+i*198963)
        const req={sample:30,palette}
        const tile=tiles[0].renderer
        const mini=new OffscreenCanvas(w,h)
        const single=resident(mini,[{renderer:tile}],{indexedBase:true,compact})
        const g=mini.getContext('webgl2')
        for(const r of [{sample:30},req,{sample:30}]){
          single.draw(r)
          const data=new Uint32Array(w*h),ref=new Uint32Array(tile.draw(r).buffer)
          g.readPixels(0,0,w,h,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(data.buffer))
          for(let j=0;j<w*h;j++)if(data[j]!==ref[(h-1-Math.floor(j/w))*w+j%w])
            throw Error('Static palette mismatch at '+j)
        }
        single.close()
      }
      geometry.close()
    }
    dest?.close()
    original?.close()
    view.close()
    return {renderer,rain,stats,setup,residentBytes:geometry?.bytes}
  },[hardware,direct,fence,process.argv.includes('--guard'),cache,compact])
  if(result.guard)console.log('Software rejected before geometry upload')
  else for(const full of [true,false]){
    const rows=result.stats.filter(r=>r.full===full)
    const mean=k=>rows.reduce((v,r)=>v+r[k],0)/rows.length
    if((full&&direct)||cache)assert(mean('bytes')===0&&mean('calls')<=9*64)
    else{
      assert(full?mean('bytes')===33177600:mean('bytes')>0&&mean('bytes')<33177600)
      assert(mean('calls')<=9)
    }
    console.log(JSON.stringify({version:browser.version(),fence,renderer:result.renderer,rain:result.rain,mode:cache?(full?(compact?'compact':'indexed'):'resident'):full?(direct?'resident':'full'):'packed',
      setup:cache?result.setup[Number(full)]:result.setup[0],spans:mean('spans'),
      bytes:mean('bytes'),calls:mean('calls'),submit:mean('submit'),sync:mean('sync'),rows}))
  }
}finally{await browser.close()}
