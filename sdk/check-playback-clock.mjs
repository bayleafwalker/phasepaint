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
        request:{sample:BigInt(100+i),outputWidth:64,outputHeight:32},
        limits:{maxPixels:2048,maxBytes:1048576,maxDecodedBytes:16*1048576}
      })))
    const at=performance.now()+50
    await Promise.all(views.map(view=>view.playAt(at)))
    await new Promise(done=>setTimeout(done,Math.max(0,at+500-performance.now())))
    const stop=performance.now()
    const shots=await Promise.all(views.map(async(view,i)=>{
      const state=await view.pause()
      const upper=performance.now()
      const sample=Number(new DataView(state.record.buffer,state.record.byteOffset).getBigUint64(12,true))
      const elapsed=(sample-100-i)*1000/view.info.hz
      if(elapsed<stop-at-1000/view.info.hz-5||elapsed>upper-at+5)
        throw Error(names[i]+' outside the shared clock interval '+[elapsed,stop-at,upper-at])
      const {record,pixels,events}=await view.snapshot({pixels:true})
      return [names[i],[[...record],btoa(String.fromCharCode(...pixels)),events]]
    }))
    return JSON.stringify(shots)
  }finally{pool.close()}
}

export async function checkClock(page,path,compare){
  function verify(json){
    const shots=JSON.parse(json)
    assert.deepEqual(shots.map(([name])=>name),['lfb','pn','lfd','qfp1','qfp2'])
    for(const [name,shot] of shots)compare(name,shot)
  }
  verify(await page.evaluate(gallery))
  console.log('Chromium shared clock matched native playback')
  if(!process.env.FIREFOX)return
  const server=createServer((req,res)=>{
    if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><body>')
    if(!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mjs|pp|wasm)$/.test(req.url))
      return res.writeHead(404).end()
    try{
      const data=readFileSync(path(req.url.slice(1)))
      const type=req.url.endsWith('.mjs')?'text/javascript':req.url.endsWith('.wasm')?'application/wasm':'application/octet-stream'
      res.writeHead(200,{'Content-Type':type}).end(data)
    }catch{res.writeHead(404).end()}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    await withFirefox(async({send,context,capabilities})=>{
      const url='http://127.0.0.1:'+server.address().port+'/'
      await send('browsingContext.navigate',{context,url,wait:'complete'})
      const result=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+gallery+')()'})
      assert.equal(result.type,'success',result.exceptionDetails?.text)
      verify(result.result.value)
      console.log('Firefox',capabilities.browserVersion,'shared clock matched native playback')
    })
  }finally{server.close()}
}
