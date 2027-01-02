// Draw times for large paintings in Chromium, with an optional earlier reader.
// CHROME=... node bench-large.mjs [REVISION] [--json]
// Each draw includes presentation on a 2D canvas and a one-pixel readback.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {loadavg,tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {compileProgram} from './painting-file.mjs'

const repo=new URL('../../../',import.meta.url).pathname
const revision=process.argv.slice(2).find(a=>!a.startsWith('--'))
const dir=mkdtempSync(join(tmpdir(),'bench-large-'))

// Deterministic noise, for span-dense masks and paths.
let seed=1
const random=n=>(seed=(Math.imul(seed,48271)>>>0)%2147483647)%n
const mask=(w,h,keep)=>Buffer.from(Array.from({length:w*h},(_,i)=>(i===0||random(100)<keep)?255:0)).toString('base64')
// Static textured tiles and moving sprites around the middle and the corners.
function scene(width,height){
  seed=1
  const place=(w,h)=>{
    const near=[[0,0],[width>>1,height>>1],[width-1920,height-1080]][random(3)]
    return [Math.max(0,Math.min(width-w,near[0]+random(1920)-w/2|0)),Math.max(0,Math.min(height-h,near[1]+random(1080)-h/2|0))]
  }
  const layers=[{kind:'plate',id:'ground',rect:[0,0,width,height],color:'#101830'}]
  for(let i=0;i<8;i++){
    const [x,y]=place(320,200)
    layers.push({kind:'mask',id:'tile-'+i,rect:[x,y,320,200],color:'#'+(0x304050+i*0x0b0705).toString(16),coverage:mask(320,200,30)})
  }
  for(let i=0;i<24;i++){
    const [x,y]=place(48,48)
    layers.push({kind:'pose',id:'sprite-'+i,clock:'c'+i%4,rect:[x,y,48,48],color:'#'+(0xffc040-i*0x030507).toString(16),coverage:mask(48,48,60),
      path:Array.from({length:12},()=>[Math.max(-x,Math.min(width-48-x,random(161)-80)),Math.max(-y,Math.min(height-48-y,random(101)-50))])})
  }
  return {version:2,id:'bench',width,height,clocks:[0,1,2,3].map(i=>({id:'c'+i})),events:[],layers}
}
const drivers=[0,1,2,3].map(i=>({id:'c'+i,seconds:[i+1,1],offset:[0,1]}))
const sizes={'1920x1080':[1920,1080],'4096x1024':[4096,1024],street:[200000,900],area:[65537,65535],limit:[1048576,4095]}
for(const [name,[w,h]] of Object.entries(sizes))writeFileSync(join(dir,name+'.lfb'),compileProgram(scene(w,h),{drivers,hz:24}))
if(revision)for(const name of ['large.mjs','program.mjs'])
  writeFileSync(join(dir,name),execFileSync('git',['-C',repo,'show',revision+':experiments/living/lifeblood/'+name]))

const types={mjs:'text/javascript',wasm:'application/wasm'}
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://x').pathname
  res.setHeader('cross-origin-opener-policy','same-origin')
  res.setHeader('cross-origin-embedder-policy','require-corp')
  if(path==='/')return res.setHeader('content-type','text/html').end('<!doctype html><title>Bench</title><body>')
  try{
    const file=path.startsWith('/bench/')?join(dir,path.slice(7)):join(repo,path)
    res.setHeader('content-type',types[path.split('.').at(-1)]??'application/octet-stream').end(readFileSync(file))
  }catch{res.writeHead(404).end()}
})
let browser
try{
  server.listen(0,'127.0.0.1');await once(server,'listening')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const rows=[]
  for(const [name,[width,height]] of Object.entries(sizes))for(const reader of revision?['before','after']:['after']){
    if(reader==='before'&&width*height>4194304)continue
    const page=await browser.newPage()
    await page.goto('http://127.0.0.1:'+server.address().port+'/')
    rows.push(...await page.evaluate(async({name,width,height,reader})=>{
      const lib=await import(reader==='before'?'/bench/large.mjs':'/experiments/living/lifeblood/large.mjs')
      const get=async url=>new Uint8Array(await (await fetch(url)).arrayBuffer())
      const [wasm,bytes]=await Promise.all([get('/experiments/living/lifeblood/life.wasm'),get('/bench/'+name+'.lfb')])
      let start=performance.now()
      const art=await lib.openLarge(wasm,bytes)
      const open=performance.now()-start
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:false})
      document.body.append(canvas)
      const fit=Math.min(1,1600/width,900/height)
      const detail=[Math.min(1600,width),Math.min(900,height)]
      const results=[]
      const views={
        full:()=>({x:0,y:0,width,height,w:Math.max(1,Math.round(width*fit)),h:Math.max(1,Math.round(height*fit))}),
        detail:()=>({x:Math.max(0,(width>>1)-800),y:Math.max(0,(height>>1)-450),width:detail[0],height:detail[1],w:detail[0],h:detail[1]})
      }
      for(const [label,view,moving] of [['full playing',views.full,false],['full redraw',views.full,false],['detail playing',views.detail,false],['detail panning',views.detail,true]]){
        const times=[],first=view()
        canvas.width=first.w;canvas.height=first.h
        let target=null,image=null
        for(let i=0;i<150;i++){
          const v={...first}
          if(moving)v.x=Math.max(0,Math.min(width-v.width,first.x+(i%60-30)*7))
          // Two samples a frame changes at least one clock's pose every time.
          const t=moving?0:2*i
          if(label==='full redraw'&&reader==='after')art.invalidate()
          start=performance.now()
          if(reader==='before'){
            image??=new ImageData(v.w,v.h)
            art.project(t,null,undefined,0n,v,image.data)
            ctx.putImageData(image,0,0)
          }else{
            const r=art.project(t,null,undefined,0n,v,null)
            const shown=new ImageData(r.rgba,r.width,r.height)
            for(let k=0;k<r.rects.length;k+=4)ctx.putImageData(shown,0,0,...r.rects.slice(k,k+4))
          }
          ctx.getImageData(0,0,1,1)
          if(i>=10)times.push(performance.now()-start)
          if(i%10===0)await new Promise(requestAnimationFrame)
        }
        times.sort((a,b)=>a-b)
        results.push({name,reader,view:label,size:first.w+'x'+first.h,median:times[times.length>>1],p95:times[Math.floor(times.length*.95)]})
      }
      const memory=await performance.measureUserAgentSpecificMemory?.()
      return results.map(r=>({...r,open,memory:memory?.bytes}))
    },{name,width,height,reader}))
    await page.close()
  }
  if(process.argv.includes('--json'))console.log(JSON.stringify(rows))
  else{
    console.log('load '+loadavg().map(n=>n.toFixed(1)).join(' '))
    for(const r of rows)console.log([r.name,r.reader,r.view,r.size,'median '+r.median.toFixed(2),'p95 '+r.p95.toFixed(2),
      'open '+r.open.toFixed(0)+' ms','memory '+(r.memory?(r.memory/1048576).toFixed(1)+' MiB':'?')].join(' | '))
  }
}finally{await browser?.close();server.close();rmSync(dir,{recursive:true})}
