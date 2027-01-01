const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const {crc32}=require('node:zlib')
const pack=path.resolve(process.argv.slice(2).find(a=>!a.startsWith('--'))||'blood-native/packs/demo.qfp.gz')
const exe=process.env.PLAYER
if(exe&&path.basename(pack)==='demo.qfp.gz')process.env.PP_PACK_DIR=path.dirname(pack)
const longForm=process.argv.includes('--long')
const late=longForm?[43200,1036799,1036800,2**32+97,2**48+31]:[]
const inject=process.argv.includes('--inject')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']})
 try{
  const p=await b.newPage({reducedMotion:'reduce'})
  await p.route('https://paint.test/**',r=>{
    const f=new URL(r.request().url()).pathname.slice(1)
    if(['web/index.html','web/runtime.js','web/runtime.wasm'].includes(f))return r.fulfill({path:f})
    if(f==='blood-native/packs/demo.qfp.gz')return r.fulfill({path:pack})
    return r.abort()
  })
  p.on('pageerror',console.error)
  await p.goto('https://paint.test/web/index.html')
  await p.waitForFunction(()=>active||!note.textContent.includes('Loading'),null,{timeout:10000})
  const status=await p.locator('output').innerText()
  assert.equal(await p.title(),'Phasepaint Player')
  assert.match(status,/^CPU · WebAssembly/)
  assert.equal(await p.locator('#swap').innerText(),'Switch to GPU')
  const results=await p.evaluate(async ({inject,sprites,late})=>{
    const results=[]
    for(const accelerated of [false,true]){
      if(accelerated)await load(source,true)
      const {gl,draw,ctx,name}=active
      if(accelerated&&!gl){if(sprites)break;throw Error('GPU unavailable or sprite pack')}
      if(gl&&(!note.textContent.startsWith('GPU · WebGL2')||swap.textContent!=='Switch to CPU'))
        throw Error('Active GPU or switch target mislabelled')
      const ext=gl?.getExtension('WEBGL_debug_renderer_info')
      const model=gl&&ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      const pixel=new Uint8Array(4)
      function sync(t){
        draw(t)
        if(gl)gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      }
      if(!gl){
        const core=[]
        for(let i=0;i<16;i++)draw(i,true)
        for(let i=0;i<384;i++){
          const start=performance.now()
          draw(i,true)
          core.push(performance.now()-start)
        }
        core.sort((x,y)=>x-y)
        results.push({name:'Wasm compose only',median:core[192],p95:core[364]})
      }
      for(let i=0;i<16;i++)sync(i)
      const times=[]
      for(let i=0;i<384;i++){
        const a=performance.now()
        sync(i)
        times.push(performance.now()-a)
      }
      const table=Uint32Array.from({length:256},(_,i)=>{
        for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0)
        return i>>>0
      })
      const data=new Uint8Array(N*4)
      const hashes=[]
      const timesToCheck=Array.from({length:385},(_,i)=>i)
      if(late.length)timesToCheck.push(...late,0)
      for(const t of timesToCheck){
        draw(t)
        if(gl)gl.readPixels(0,0,WIDTH,HEIGHT,gl.RGBA,gl.UNSIGNED_BYTE,data)
        else data.set(ctx.getImageData(0,0,WIDTH,HEIGHT).data)
        if(inject&&gl&&t===31)data[0]^=1
        let crc=-1
        for(let y=0;y<HEIGHT;y++){
          const start=(gl?HEIGHT-1-y:y)*WIDTH*4
          for(let j=start;j<start+WIDTH*4;j++)crc=(crc>>>8)^table[(crc^data[j])&255]
        }
        hashes.push((~crc)>>>0)
      }
      if(gl&&(gl.getError()||gl.isContextLost()))throw Error('readback failure')
      times.sort((a,b)=>a-b)
      results.push({name,model,median:times[192],p95:times[364],hashes})
    }
    return results
  },{inject,late,sprites:process.argv.includes('--sprites')})
  console.log(results.shift())
  for(const {hashes,...summary} of results){
    console.log(summary)
    assert.equal(hashes[0],hashes.at(-1))
    if(longForm)assert.notEqual(hashes[384],hashes[0])
    assert(new Set(hashes).size>1)
    const wrong=hashes.findIndex((v,i)=>v!==results[0].hashes[i])
    assert.equal(wrong,-1,'GPU differs at '+wrong)
  }
  if(results.length===2)assert.match(results[1].model,/NVIDIA|Intel|AMD|Apple/)
  else assert(process.argv.includes('--sprites'))
  if(process.env.REPORT)assert.deepEqual(results[0].hashes.slice(0,384),JSON.parse(fs.readFileSync(process.env.REPORT)).frameCRC32)
  if(exe){
    const seeks=[0,1,31,96,189,383,384]
    seeks.push(...late)
    for(const t of seeks){
      const raw=execFileSync(exe,['--seek','demo',String(t)],{maxBuffer:5000000})
      assert.equal(crc32(raw),results[0].hashes[t<=384?t:385+late.indexOf(t)],'native differs at '+t)
    }
  }
  console.log('Passed')
 }finally{await b.close()}
})()
