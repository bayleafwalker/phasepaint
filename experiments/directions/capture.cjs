// Capture original Orchard lighting at fixed civil times. No viewer data.
const {chromium}=require('playwright')
const path=require('node:path')
const fs=require('node:fs/promises')
;(async()=>{
 const out=process.argv[2]
 if(!out)throw Error('Pass a fresh output directory')
 await fs.mkdir(out)
 const root=path.resolve(__dirname,'../..')
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']})
 try{
  const p=await b.newPage({reducedMotion:'reduce'})
  await p.route('https://paint.test/**',r=>{
   const f=path.resolve(root,'.'+new URL(r.request().url()).pathname)
   // An indexed plate cannot move the limb. Pin both bodies and the
   // reflected light to one opening, avoiding ghost suns between day keys.
   if(f===path.join(root,'experiments/tidebook/common.glsl'))
     return fs.readFile(f,'utf8').then(src=>r.fulfill({body:'#define FIXED_LIMB\n'+src}))
   return f.startsWith(root+'/')?r.fulfill({path:f,...(f.endsWith('.mjs')?{contentType:'text/javascript'}:{})}):r.abort()
  })
  await p.goto('https://paint.test/experiments/tidebook/index.html')
  await p.waitForSelector('canvas[data-ready]')
  const times=[0,270,330,360,400,480,720,960,1035,1080,1130,1200]
  for(const weather of ['clear','storm','flurry'])for(const minute of times){
   const image=await p.evaluate(({minute,weather})=>{
    canvas.width=860;canvas.height=360
    const gl=canvas.getContext('webgl2')
    bay.set(held,20600*86400+60*minute,0)
    $('weather').value=weather
    draw(opened,[0,0,80],[])
    const raw=new Uint8Array(860*360*4)
    gl.readPixels(0,0,860,360,gl.RGBA,gl.UNSIGNED_BYTE,raw)
    if(gl.getError()||gl.isContextLost())throw Error('readback failed')
    let s=''
    for(let i=0;i<raw.length;i+=8192)s+=String.fromCharCode(...raw.subarray(i,i+8192))
    return btoa(s)
   },{minute,weather})
   await fs.writeFile(path.join(out,weather+'-'+minute+'.rgba'),Buffer.from(image,'base64'))
  }
  await fs.writeFile(path.join(out,'times.json'),JSON.stringify(times))
 }finally{await b.close()}
})()
