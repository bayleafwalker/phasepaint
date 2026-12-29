// Cost observations for a declared itinerary. Use only Blood-validated,
// expanded programs and reference frames. No knowledge of the painting.
import assert from 'node:assert/strict'
import {openPages} from './pages.mjs'

function spans(program){
  const words=new Uint32Array(program.copyProgram().buffer)
  assert.equal(words[0],0x3142464c)
  let at=8+3*words[4]+54*words[6]
  const layers=program.layers.map(({clock,poses})=>{
    const ink=words[at],base=at+3
    at=words[base+poses]
    return (tick,phases)=>{
      let slot=base
      if(clock!==null){
        const [period,step,offset]=program.schedule[clock].map(BigInt)
        const n=phases?BigInt(phases[clock][0]):(tick*step+offset)%period
        slot+=Number(n*BigInt(poses)/period)
      }
      return {ink,runs:words.subarray(words[slot],words[slot+1])}
    }
  })
  assert.equal(at,words.length)
  return (tick,phases)=>layers.map(active=>active(tick,phases))
}

// Linear merge of two sorted span lists for the same layer index.
function changed(a,b){
  if(!a||!b||a.ink!==b.ink)return ((a?.runs.length??0)+(b?.runs.length??0))/2
  const p=a.runs,q=b.runs
  let count=(p.length+q.length)/2
  for(let i=0,j=0;i<p.length&&j<q.length;){
    const order=p[i]-q[j]||p[i+1]-q[j+1]
    if(!order)count-=2
    if(order<=0)i+=2
    if(order>=0)j+=2
  }
  return count
}

function crop(frame,pitch,[x,y,w,h],last){
  const pixels=new Uint32Array(w*h)
  let left=w,top=h,right=-1,bottom=-1
  const resize=last?.w!==w||last.h!==h
  for(let j=0;j<h;j++){
    const start=(j+y)*pitch+x
    pixels.set(frame.subarray(start,start+w),j*w)
    if(!resize)for(let i=0;i<w;i++){
      const index=j*w+i
      if(pixels[index]!==last.pixels[index]){
        left=Math.min(left,i);right=Math.max(right,i)
        top=Math.min(top,j);bottom=j
      }
    }
  }
  const upload=resize?w*h*4:right<0?0:4*(right-left+1)*(bottom-top+1)
  return {pixels,w,h,upload}
}

export function observe(full,base,route){
  const current=spans(full),old=base&&spans(base)
  let last
  return route.map(({sample,rect,visible,phases,basePhases})=>{
    const work={sourceWrites:0,drawSpans:0,upload:0}
    if(base)Object.assign(work,{changedSpans:0,editPixels:0,visibleEditPixels:0})
    if(!visible)return work
    const t=BigInt(sample)
    const active=current(t,phases)
    work.sourceWrites=full.width*full.height
    for(const {runs} of active){
      work.drawSpans+=runs.length/2
      for(let i=0;i<runs.length;i+=2)work.sourceWrites+=runs[i+1]-runs[i]
    }
    const pixels=new Uint32Array((phases?full.drawPhases(phases):full.draw(t)).buffer)
    last=crop(pixels,full.width,rect,last)
    work.upload=last.upload
    if(base){
      const initial=old(t,basePhases)
      for(let i=0;i<Math.max(active.length,initial.length);i++)
        work.changedSpans+=changed(active[i],initial[i])
      const before=new Uint32Array((basePhases?base.drawPhases(basePhases):base.draw(t)).buffer)
      const [x,y,w,h]=rect
      for(let i=0;i<pixels.length;i++)if(before[i]!==pixels[i]){
        work.editPixels++
        const u=i%full.width,v=Math.floor(i/full.width)
        if(u>=x&&u<x+w&&v>=y&&v<y+h)work.visibleEditPixels++
      }
    }
    return work
  })
}

const counters={bytes:'bytes',requests:'requestCount',repeated:'refetchBytes',
  decoded:'decodedBytes',repeatDecoded:'repeatDecodedBytes',evictions:'evictions'}

export async function replay(wasm,path,pin,probe,full,route,work,cacheBytes,lookahead,flow){
  const totals={assembled:0}
  for(const key of [...Object.keys(work[0]),...Object.keys(counters)])totals[key]=0
  const result={cacheBytes,totals,peak:0,stops:[]}
  if(flow)result.flow=flow
  if(lookahead)result.lookahead=true
  let reader,view
  for(const [index,stop] of route.entries()){
    const receipt={...work[index],assembled:0}
    for(const key of Object.keys(counters))receipt[key]=0
    if(stop.visible){
      const t=BigInt(stop.sample)
      const options=flow?{phases:[stop.phases]}:{ticks:[t]}
      if(lookahead){
        const future=route.slice(index+1).filter(s=>s.visible)
        if(flow)options.futurePhases=future.map(s=>s.phases)
        else options.futureTicks=future.map(s=>BigInt(s.sample))
      }
      const minimum=probe.requiredBytes({})
      const required=minimum>cacheBytes?minimum:probe.requiredBytes(options)
      if(required>cacheBytes){
        result.minimum=required
        result.stoppedAt=stop.sample
        result.stage=minimum>cacheBytes?'index':'pose'
        break
      }
      reader??=await openPages(wasm,path,pin,{cacheBytes})
      const page=await reader.prepare(options)
      assert.equal(page.programBytes,reader.residentBytes)
      assert(page.programBytes<=cacheBytes)
      result.peak=Math.max(result.peak,page.programBytes)
      if(page!==view)receipt.assembled=page.programBytes
      view=page
      if(flow){
        assert.deepEqual(view.drawPhases(stop.phases),full.drawPhases(stop.phases))
        assert.deepEqual(view.eventsAtPhases(stop.phases),full.eventsAtPhases(stop.phases))
      }else{
        assert.deepEqual(view.draw(t),full.draw(t))
        assert.deepEqual(view.events(t),full.events(t))
      }
      for(const [key,field] of Object.entries(counters))receipt[key]=reader[field]-totals[key]
    }
    for(const [key,value] of Object.entries(receipt))totals[key]+=value
    result.stops.push({...stop,...receipt})
  }
  return result
}
