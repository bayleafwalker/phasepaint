import {barriers,control,verifyControl} from './check-worker-control.mjs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {withFirefox} from '../assurance/firefox.mjs'

// Shared verbatim between the Chromium and stock Firefox drivers.
async function gallery(){
  const {playbackPool}=await import('./playback.mjs')
  const names=['lfb','pn','lfd','qfp1','qfp2']
  const pool=playbackPool({workers:2,maxDecodedBytes:80*1048576})
  try{
    const views=await Promise.all(names.map((name,i)=>pool.open(
      document.body.appendChild(document.createElement('canvas')),name+'.pp',{
        trace:128,request:{sample:BigInt(100+i),outputWidth:64,outputHeight:32},
        limits:{maxPixels:2048,maxBytes:1048576,maxDecodedBytes:16*1048576}
      })))
    const at=performance.now()+50
    const wait=ms=>new Promise(done=>setTimeout(done,ms))
    const hide=hidden=>{
      Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
    }
    await Promise.all(views.slice(0,3).map(view=>view.playAt(at,{follow:true})))
    await wait(Math.max(0,at+100-performance.now()))
    hide(true)
    await views[3].playAt(at,{follow:true})
    const snapshots=()=>Promise.all(views.map(v=>v.snapshot()))
    const before=await snapshots()
    await wait(400)
    const after=await snapshots()
    if(after.some((s,i)=>!s.hidden||s.running||s.draws!==before[i].draws))
      throw Error('A hidden view kept drawing')
    hide(false)
    await views[4].playAt(at,{follow:true})
    await wait(100)
    const stop=performance.now()
    const shots=await Promise.all(views.map(async(view,i)=>{
      const state=await view.pause()
      const upper=performance.now()
      const sample=Number(new DataView(state.record.buffer,state.record.byteOffset).getBigUint64(12,true))
      const elapsed=(sample-100-i)*1000/view.info.hz
      if(elapsed<stop-at-1000/view.info.hz-5||elapsed>upper-at+5)
        throw Error(names[i]+' outside the shared clock interval '+[elapsed,stop-at,upper-at])
      const {record,pixels,events}=await view.snapshot({pixels:true})
      return [names[i],[[...record],btoa(String.fromCharCode(...pixels)),events],state.timing]
    }))
    // A second pass deliberately rewinds past the last draw. Hold the
    // requested instant fixed while varying each command delivery time.
    const exact=await Promise.all(views.map(async(view,i)=>{
      const start=BigInt(100+i)
      await view.set({sample:start,outputWidth:64,outputHeight:32})
      await view.playAt(at,{follow:true})
      await wait(10*i)
      const state=await view.pauseAt(at+250)
      const sample=new DataView(state.record.buffer,state.record.byteOffset).getBigUint64(12,true)
      if(sample!==start+BigInt(view.info.hz)/4n||state.playing)
        throw Error(names[i]+' missed shared pause')
      const {record,pixels,events}=await view.snapshot({pixels:true})
      return [names[i],[[...record],btoa(String.fromCharCode(...pixels)),events],state.timing]
    }))
    const previews=await Promise.all(views.map(async(view,i)=>{
      const burst=Array.from({length:128},(_,j)=>view.preview({
        sample:BigInt(j*17),outputWidth:64,outputHeight:32,
        ...(i===0||i===2?{viewport:{x:j%25,y:j%9,width:72,height:40},
          phases:{turn:[j%30,30],swell:[j%29,29]}}:{})
      }))
      // The trailing snapshot must see the final drag position even
      // when the page has not awaited any of the edit responses.
      const capture=view.snapshot({pixels:true})
      const results=await Promise.all(burst)
      const last=results.at(-1)
      if(!results[0]||!last||results.slice(1,-1).some(r=>r!==null)||
        last.draws!==results[0].draws+1)throw Error('Drag preview backlog')
      const {record,pixels,events}=await capture
      if(record.some((v,j)=>v!==last.record[j])||
        new DataView(record.buffer,record.byteOffset).getBigUint64(12,true)!==2159n)
        throw Error('Readback overtook preview')
      return [names[i],[[...record],btoa(String.fromCharCode(...pixels)),events],last.timing]
    }))
    const {load}=await import('./host.mjs')
    const {compilePerformance,compileTake,openTake}=await import('./take.mjs')
    const takes=[],dense=[]
    for(const [i,name] of names.entries()){
      const scene=await load(name+'.pp',{portable:true})
      try{
        const frame={outputWidth:64,outputHeight:32}
        const request=scene.restore(Uint8Array.from(previews[i][1][0]))
        delete request.sample
        const bytes=compileTake(scene,[{us:0,request:{...frame,sample:11n}},
          {us:3001,request},{us:900000,request:{...frame,sample:42n}}])
        const take=openTake(scene,bytes)
        await views[i].set(take.recordAt(1000000))
        const us=BigInt(Math.ceil(1e6/take.hz))
        const state=await views[i].set(take.recordAt(us))
        const {record,pixels,events}=await views[i].snapshot({pixels:true})
        if(new DataView(record.buffer,record.byteOffset).getBigUint64(12,true)!==12n)
          throw Error('A camera edit restarted the sample clock')
        takes.push([name,[[...record],btoa(String.fromCharCode(...pixels)),events],state.timing])
        if(scene.info.clocks.length){
          const id=scene.info.clocks[0]
          const source={channels:['drive'],frames:[0,7,10].map(ms=>({ms,value:()=>[ms,11]}))}
          const track=openTake(scene,compilePerformance(scene,source,{[id]:'drive'},frame,'TD01'))
          await views[i].set(track.recordAt(10000))
          const sparse=openTake(scene,compilePerformance(scene,source,{[id]:'drive'},frame,'TC01'))
          const seek=sparse.recordAt(9999)
          if(track.recordAt(9999).some((b,j)=>b!==seek[j]))throw Error('Packed clock mismatch')
          const at=await views[i].set(seek)
          const snap=await views[i].snapshot({pixels:true})
          if(scene.restore(snap.record).phases[id][0]!==7)throw Error('Incorrect dense seek')
          dense.push([name,[[...snap.record],btoa(String.fromCharCode(...snap.pixels)),snap.events],at.timing])
        }
      }finally{scene.close()}
    }
    await Promise.all(views.map(view=>view.close()))

    // Let each worker own the recording and wake itself. Holding every
    // clock means the two authored changes must wake an otherwise idle view.
    const timed=[]
    const limits={maxPixels:2048,maxBytes:1048576,maxDecodedBytes:16*1048576}
    for(const [name,layout] of [['lfb','TK01'],['lfd','TD01'],['pn','TC01']]){
      const source=name+'.pp'
      const scene=await load(source,{portable:true})
      let view,renderer
      try{
        const [id,...others]=scene.info.clocks
        const frame={outputWidth:64,outputHeight:32,
          phases:Object.fromEntries(others.map(k=>[k,[1,3]]))}
        const frames=[0,60,140].map((ms,i)=>({ms,value:()=>[i,5]}))
        const wire=layout==='TK01'?compileTake(scene,frames.map(({ms,value},i)=>({
          us:ms*1000,request:{...frame,outputWidth:i===1?48:64,
            phases:{...frame.phases,[id]:value()},...(i===2?{sample:29n}:{})}
        }))):compilePerformance(scene,{channels:['drive'],frames},{[id]:'drive'},frame,layout)
        const take=openTake(scene,wire)
        renderer=await scene.createRenderer()
        const canvas=document.body.appendChild(document.createElement('canvas'))
        if(layout==='TK01'){
          const bad=wire.slice()
          bad[bad.length-1]^=1
          const rejected=await pool.open(canvas,source,{limits,take:bad}).then(
            v=>{v.close();return false},()=>true)
          if(!rejected||pool.stats().views)throw Error('Damaged recording admitted or leaked')
          // Reusing the same canvas detects premature transfer on rejection.
        }
        view=await pool.open(canvas,source,{limits,take:wire,timeUs:2000n})
        if(view.info.takeCount!==3||pool.stats().takeBytes!==wire.length)
          throw Error(layout+' recording not reserved')
        wire.fill(0)
        async function capture(at){
          const snap=await view.snapshot({pixels:true})
          const expected=take.recordAt(at)
          if(snap.timeUs!==at||snap.wakeUs!==take.nextChange(renderer,at)||
            expected.length!==snap.record.length||expected.some((b,i)=>snap.record[i]!==b))
            throw Error(layout+' recording mismatch at '+at)
          timed.push([name,layout,[[...snap.record],btoa(String.fromCharCode(...snap.pixels)),snap.events]])
          return snap
        }
        const initial=await capture(2000n)
        await view.play()
        const until=performance.now()+8000
        let crossed
        do{
          await wait(40)
          crossed=await view.snapshot()
        }while(crossed.timeUs<140000n&&performance.now()<until)
        if(!(crossed.timeUs>=140000n)||crossed.draws<=initial.draws)
          throw Error(layout+' missed automatic key change')
        const paused=await view.pause()
        await capture(paused.timeUs)
        await view.seekTime(59999n)
        await capture(59999n)
        await view.seekTime(2000n)
        // The follower receives an already elapsed interval, then seeks
        // backwards to exactly the first switch, including the initial offset.
        const start=Math.floor(performance.now())-200
        await view.playAt(start,{follow:true})
        await view.pauseAt(start+58)
        await capture(60000n)
      }finally{await view?.close();renderer?.close();scene.close()}
    }
    if(pool.stats().takeBytes||pool.stats().views)throw Error('Take reservation leaked')
    return JSON.stringify({shots,exact,previews,takes,dense,timed})
  }finally{delete document.hidden;pool.close()}
}

export async function checkClock(page,path,compare){
  function verify(json){
    const result=JSON.parse(json)
    assert.deepEqual(result.timed.map(([,layout])=>layout),
      ['TK01','TD01','TC01'].flatMap(layout=>Array(4).fill(layout)))
    for(const [name,,shot] of result.timed)compare(name,shot)
    assert.deepEqual(result.dense.map(([name])=>name),['lfb','pn','lfd'])
    for(const [name,shot] of result.dense)compare(name,shot)
    for(const shots of [result.shots,result.exact,result.previews,result.takes]){
      assert.deepEqual(shots.map(([name])=>name),['lfb','pn','lfd','qfp1','qfp2'])
      for(const [name,shot,timing] of shots){
        compare(name,shot)
        for(const field of ['dispatchMs','serviceMs','replyMs','roundTripMs'])
          assert.ok(Number.isFinite(timing[field])&&timing[field]>=0)
      }
      console.log(JSON.stringify(shots.map(([name,,timing])=>({name,...timing}))))
    }
  }
  verify(await page.evaluate(gallery))
  console.log('Chromium shared clock matched native playback')
  const server=createServer((req,res)=>{
    const isolated=req.url.startsWith('/control/')
    if(isolated){
      res.setHeader('Cross-Origin-Opener-Policy','same-origin')
      res.setHeader('Cross-Origin-Embedder-Policy','require-corp')
      req.url=req.url.slice(8)
    }
    if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><body>')
    if(!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mjs|pp|wasm)$/.test(req.url))
      return res.writeHead(404).end()
    try{
      let data=readFileSync(path(req.url.slice(1)))
      if(isolated&&req.url==='/playback-worker.mjs')data=data.toString()+'\n;('+barriers+')()'
      const type=req.url.endsWith('.mjs')?'text/javascript':req.url.endsWith('.wasm')?'application/wasm':'application/octet-stream'
      res.writeHead(200,{'Content-Type':type}).end(data)
    }catch{res.writeHead(404).end()}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    const url='http://127.0.0.1:'+server.address().port+'/'
    const local=await page.context().browser().newPage()
    try{
      await local.goto(url+'control/')
      verifyControl(await local.evaluate(control),compare)
    }finally{await local.close()}
    if(!process.env.FIREFOX)return
    await withFirefox(async({send,context,capabilities})=>{
      await send('browsingContext.navigate',{context,url,wait:'complete'})
      const result=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+gallery+')()'})
      assert.equal(result.type,'success',result.exceptionDetails?.text)
      verify(result.result.value)
      console.log('Firefox',capabilities.browserVersion,'shared clock matched native playback')
      await send('browsingContext.navigate',{context,url:url+'control/',wait:'complete'})
      const barrier=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+control+')()'})
      assert.equal(barrier.type,'success',barrier.exceptionDetails?.text)
      verifyControl(barrier.result.value,compare)
    },90000)
  }finally{server.close()}
}
