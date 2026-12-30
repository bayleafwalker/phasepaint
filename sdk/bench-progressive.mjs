// Local static HTTP, real Chromium cache, observed renderer high-water mark.
// No request interception. A short reply deliberately violates Content-Length.
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,extname} from 'node:path'
import {gzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {publishLayers} from './progressive.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-cache-'))
const path=name=>join(root,name)
const repeats=Number(process.env.PP_REPEATS??3)
const compare=process.env.PP_WORKER==='1'
const modes=compare?['patch','worker']:['patch','direct','cut']
const delay=Number(process.env.PP_DELAY??20)
const rate=Number(process.env.PP_MBPS??10)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=21&&repeats%2)
assert.ok(Number.isFinite(delay)&&delay>=0&&delay<=500&&rate>=1&&rate<=10000)

// Each edition has the same changing lower layer. Detail adds another
// independent colour and clock. Each pose has one span per scanline.
function pattern(layers){
  const words=[0x3142464c,640,360,60,2,layers,0,0xff121212,1024,1,0,512,1,0]
  let seed=431
  for(let layer=0;layer<layers;layer++){
    const count=layer?512:1024
    words.push(layer?0xff00ccff:0xffaabbcc,layer,count)
    const table=words.length
    for(let i=0;i<=count;i++)words.push(0)
    for(let i=0;i<count;i++){
      words[table+i]=words.length
      for(let y=0;y<360;y++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0
        const x=1720*y+(seed>>>16)%610
        words.push(x,x+30)
      }
    }
    words[table+count]=words.length
  }
  return new Uint8Array(Uint32Array.from(words).buffer)
}

async function peakReader(page,cdp){
  const pids=new Set()
  const collect=({value})=>{
    for(const entry of value)if(entry.name==='pp-page')pids.add(entry.pid)
  }
  cdp.on('Tracing.dataCollected',collect)
  await cdp.send('Tracing.start',{categories:'blink.user_timing'})
  await page.evaluate(()=>performance.mark('pp-page'))
  const done=once(cdp,'Tracing.tracingComplete')
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected',collect)
  assert.equal(pids.size,1)
  const [pid]=pids
  return ()=>Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^VmHWM:\s+(\d+) kB/m)[1])
}

// Instrument only the temporary served copies. Require unique anchors
// so a change of SDK layout cannot silently invalidate stage timings.
const stages=process.env.PP_STAGES==='1'
if(stages)assert.ok(compare,'Set PP_WORKER=1 to profile both upgrade paths')
const marks={
  'host.mjs':[['if(patch.fullPin&&await digest(wire)','verify']],
  'core.mjs':[['let {media,panorama,first,reopen}=','media'],['const index=layers?inspect(first)','inspect'],
    ['const info=Object.freeze({...details','ready']],
  'program.mjs':[['const {instance}=await WebAssembly.instantiate','wasm'],
    ['if(!e.program_index(','blood'],['const data=new Uint32Array(e.memory.buffer,base,words)','indexed']],
  'element.mjs':[['candidate.draw(request)','draw'],['renderer.close();scene.close()','drawn']]
}
function instrument(name,bytes){
  let source=bytes.toString()
  for(const [anchor,stage] of marks[name]){
    assert.equal(source.split(anchor).length,2,anchor)
    source=source.replace(anchor,"performance.mark('pp-"+stage+"');"+anchor)
  }
  return Buffer.from(source)
}

async function pair(dir,mode){
  const assets=new Map()
  for(const name of readdirSync(dir,{recursive:true})){
    const type={'.html':'text/html','.mjs':'text/javascript','.wasm':'application/wasm',
      '.pp':'application/octet-stream','.lfr':'application/octet-stream'}[extname(name)]
    if(!type)continue
    let body=readFileSync(join(dir,name))
    if(stages&&marks[name])body=instrument(name,body)
    if(name==='index.html'){
      let html=body.toString().replace('<phase-paint ','<phase-paint stats ')
      if(mode==='worker')html=html.replace(' stats ',' stats detail-worker ')
      if(mode==='direct')html=html.replace(/src="\.\/base.pp".* autoplay/,'src="./detail.pp" autoplay')
      body=Buffer.from(html)
    }
    const gzip=!['base.pp','detail.lfr'].includes(name)
    assets.set('/'+name,{body:gzip?gzipSync(body,{level:9}):body,type,gzip})
  }
  let log=[],cut=mode==='cut'
  const server=createServer((req,res)=>{
    const a=assets.get(req.url)
    if(!a){res.writeHead(404).end();return}
    const broken=cut&&req.url==='/detail.lfr'
    if(broken)cut=false
    const data=broken?a.body.subarray(0,a.body.length>>1):a.body
    log.push({name:req.url,size:data.length})
    const headers={'Content-Type':a.type,'Content-Length':a.body.length,
      'Cache-Control':'public,max-age=3600,immutable'}
    if(a.gzip)headers['Content-Encoding']='gzip'
    if(broken)headers.Connection='close'
    // Delay each response independently, without implying a shared link.
    setTimeout(()=>{
      res.writeHead(200,headers)
      res.end(data)
    },delay+data.length*8/(1000*rate))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/index.html'
  let browser
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME})
    const ctx=await browser.newContext({reducedMotion:'no-preference'})
    const cdp=await browser.newBrowserCDPSession()
    const rows=[]
    for(const warm of [false,true]){
      log=[]
      const page=await ctx.newPage()
      page.setDefaultTimeout(30000)
      await page.addInitScript(()=>{
        const state=window.stats={ready:[],fallback:0,workerFallback:0,gap:0}
        document.addEventListener('workerfallback',()=>state.workerFallback++,true)
        function watch(){
          const now=performance.now()
          if(state.start){
            state.gap=Math.max(state.gap,now-state.previous)
            if(state.ready.length===2){state.finished=true;return}
          }
          state.previous=now
          requestAnimationFrame(watch)
        }
        requestAnimationFrame(watch)
        function submitted(){
          const now=performance.now()
          if(state.start&&!state.finished)
            state.submitGap=Math.max(state.submitGap??0,now-state.lastDraw)
          state.lastDraw=now
        }
        document.addEventListener('viewready',()=>{
          state.ready.push(performance.now())
          if(state.ready.length===2)submitted()
        },true)
        document.addEventListener('patchfallback',()=>state.fallback++,true)
        let first
        document.addEventListener('framesubmit',e=>{
          submitted()
          if(state.motion)return
          const c=e.target.querySelector('canvas')
          const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
          if(!first)first=pixels
          else if(pixels.some((v,i)=>first[i]!==v))state.motion=performance.now()
        },true)
      })
      await page.goto(url)
      await page.waitForFunction(()=>window.stats.motion)
      const peak=await peakReader(page,cdp)
      const opening=peak(),split=log.length
      if(mode!=='direct'){
        await page.evaluate(()=>{
          window.stats.start=performance.now()
          document.querySelectorAll('phase-paint button')[1].click()
        })
        await page.waitForFunction(()=>window.stats.finished)
      }
      const final=peak()
      const result=await page.evaluate(async()=>{
        const el=document.querySelector('phase-paint'),canvas=el.querySelector('canvas')
        el.querySelector('button').click()
        await new Promise(resolve=>requestAnimationFrame(resolve))
        const record=Array.from(el.saveView())
        const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
        const hash=await crypto.subtle.digest('SHA-256',rgba)
        const marks=Object.fromEntries(performance.getEntriesByType('mark')
          .filter(m=>m.startTime>=window.stats.start).map(m=>[m.name,m.startTime]))
        return {...window.stats,marks,record,hash:Array.from(new Uint8Array(hash))}
      })
      const view=path('view.pr')
      writeFileSync(view,Uint8Array.from(result.record))
      const pixels=execFileSync('sdk/native/out/mole',[join(dir,'detail.pp'),'--request',view],
        {stdio:['ignore','pipe','pipe'],maxBuffer:21*1024*1024})
      assert.deepEqual(result.hash,Array.from(createHash('sha256').update(pixels).digest()))
      assert.equal(result.fallback,!warm&&mode==='cut'?1:0)
      assert.equal(result.workerFallback,0)
      const names=log.map(e=>e.name)
      if(!warm){
        assert.equal(names.includes('/detail.lfr'),mode!=='direct')
        assert.equal(names.includes('/detail.pp'),mode==='direct'||mode==='cut')
        assert.equal(names.includes('/upgrade-worker.mjs'),mode==='worker')
        assert.equal(names.includes('/base.pp'),mode!=='direct')
      }else assert.deepEqual(names,[])
      const total=entries=>entries.reduce((n,r)=>n+r.size,0)
      const timings={}
      if(stages){
        const list=['verify','media','wasm','blood','indexed','inspect','ready','draw','drawn']
        for(let i=1;i<list.length;i++){
          const elapsed=result.marks['pp-'+list[i]]-result.marks['pp-'+list[i-1]]
          assert.ok(elapsed>=0,'Missing or unordered marker '+list[i])
          timings[list[i-1]+'Ms']=elapsed
        }
      }
      rows.push({mode,warm,...timings,openingBytes:total(log.slice(0,split)),moreBytes:total(log.slice(split)),
        firstMs:result.ready[0],motionMs:result.motion,
        upgradeMs:result.start?result.ready[1]-result.start:0,maxGapMs:result.gap,maxSubmitGapMs:result.submitGap??0,openingKiB:opening,peakKiB:final,
        growthKiB:final-opening})
      await page.close()
    }
    return rows
  }finally{server.closeAllConnections();server.close();await browser?.close()}
}

try{
  const stress=process.env.PP_STRESS==='1'
  if(stress){
    writeFileSync(path('base.pp'),pattern(1))
    writeFileSync(path('north-mole.pp'),pattern(2))
  }else await build(root)
  const sizes=await publishLayers(path('base.pp'),path('north-mole.pp'),path('site'))
  assert.ok(sizes.usePatch)
  console.log({stress,repeats,delay,rate,...sizes})
  const all=[]
  for(let i=0;i<repeats;i++){
    for(let j=0;j<modes.length;j++)all.push(...await pair(path('site'),modes[(i+j)%modes.length]))
  }
  for(const mode of modes)for(const warm of [false,true]){
    const rows=all.filter(r=>r.mode===mode&&r.warm===warm)
    const values=Object.fromEntries(Object.keys(rows[0]).slice(2).map(key=>
      [key,+rows.map(row=>row[key]).sort((a,b)=>a-b)[repeats>>1].toFixed(1)]))
    console.log(JSON.stringify({mode,warm,...values}))
  }
}finally{rmSync(root,{recursive:true,force:true})}
