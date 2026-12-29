import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const url=process.argv[2]
assert.match(url,/^http:\/\/127\.0\.0\.1:[0-9]+\/$/)
const {reference,routes,flow,profiles,cacheBytes,sha256,rounds}=JSON.parse(readFileSync(0,'utf8'))
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
try{
  const page=await browser.newPage()
  await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
  await page.goto(url)
  await page.evaluate(async({reference,flow,cacheBytes})=>{
    const {openPages}=await import('/blood-native/transport/pages.mjs')
    const {presenter}=await import('/blood-native/transport/present.mjs')
    const {openProgram}=await import('/experiments/living/lifeblood/program.mjs')
    const load=async path=>(await fetch(path)).arrayBuffer()
    const wasm=await load('/experiments/living/lifeblood/life.wasm')
    const {current_phase}= (await WebAssembly.instantiate(await load('/studio/current/current.wasm'))).instance.exports
    const full=await openProgram(wasm,new Uint8Array(await load(reference)))
    const {width,height,hz}=full
    const phases=sample=>full.schedule.map(([p,s,o],i)=>[
      current_phase(BigInt(Math.ceil(sample*1000/hz)),i,...flow,hz,p,s,o,0xffffffff)>>>0,p])
    const canvas=document.querySelector('canvas'),present=presenter(canvas)
    const reset=()=>canvas.dispatchEvent(new Event('contextrestored'))
    window.begin=()=>{
      performance.clearResourceTimings()
      reset()
      let reader
      window.visit=async({url,pin,rect,sample,future})=>{
        const current=phases(sample)
        const options={phases:[current]}
        if(future)options.futurePhases=future.map(phases)
        const start=performance.now()
        reader??=await openPages(wasm,url,pin,{cacheBytes})
        const view=await reader.prepare(options)
        const frame=view.drawPhases(current)
        present(frame,width,height,rect)
        const elapsed=performance.now()-start
        const check=full.drawPhases(current)
        for(let i=0;i<check.length;i++)if(check[i]!==frame[i])throw Error('Pixel mismatch')
        return {elapsed,bytes:reader.bytes,requests:reader.requestCount}
      }
    }
  },{reference,flow,cacheBytes})
  const measurements=[]
  for(let round=0;round<rounds;round++)for(const {mbps,delay,layouts} of profiles){
    for(const {step,url,pin} of round%2?[...layouts].reverse():layouts){
      for(const guided of round%2?[true,false]:[false,true])for(const [name,route] of Object.entries(routes)){
        await page.evaluate(()=>window.begin())
        const stops=route.filter(s=>s.visible!==false)
        let bytes=0,requests=0
        const ready=[],waves=[]
        for(const [i,stop] of stops.entries()){
          const input={url,pin,...stop}
          if(guided)input.future=stops.slice(i+1).map(s=>s.sample)
          const res=await page.evaluate(opts=>window.visit(opts),input)
          ready.push(Math.round(res.elapsed*10)/10)
          const cold=i===0?2:0
          waves.push(cold+Math.ceil((res.requests-requests-cold)/4))
          bytes=res.bytes
          requests=res.requests
        }
        const metrics=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>
          [e.responseStart-e.requestStart,e.responseEnd-e.requestStart,e.encodedBodySize]))
        assert.equal(metrics.length,requests)
        assert.equal(metrics.reduce((n,r)=>n+r[2],0),bytes)
        const median=column=>Math.round(metrics.map(r=>r[column]).sort((a,b)=>a-b)[requests>>1]*10)/10
        assert(median(0)>=delay-1)
        const row={mbps,delay,round,step,policy:guided?'guided':'free',name,bytes,requests,
          waves:waves.reduce((a,b)=>a+b),medianFirstByte:median(0),medianResponse:median(1),ready}
        measurements.push(row)
        console.error(mbps,step,row.policy,name,Math.round(ready.reduce((a,b)=>a+b)))
      }
    }
  }
  console.log(JSON.stringify({version:browser.version(),sha256,flow,cacheBytes,rounds,measurements}))
}finally{await browser.close()}
