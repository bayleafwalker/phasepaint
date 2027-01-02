// PR01. A request preserves a moment and which clocks still follow time.
import {openIdentified,checkGrid} from './core.mjs'
import {crc} from './media/index.mjs'
import {requestCodec} from './media/record.mjs'

export async function openEdition(input,options={}){
  if(input instanceof ArrayBuffer)input=new Uint8Array(input)
  if(!(input instanceof Uint8Array && input.length<=36*1024*1024 &&
    input.length<=(options.limits?.maxBytes??Infinity) && options.ground===undefined))throw RangeError('Invalid or incompatible PR01 request')
  const {scene,id,size}=await openIdentified(input,options)
  const {format,width,height,clocks}=scene.info
  // Only hosts supplying a reviewed graphics backend can bind SP01.
  const spatial=format==='SP01'&&typeof options.backend==='function'&&size<=65536
  if(!spatial&&!['LFB1','LFB2','LFD1','LFD2','PN01','QFP1','QFP2'].includes(format)){
    scene.close()
    throw RangeError('Unsupported request profile')
  }
  const codec=requestCodec({id,size,width,height,clocks,coverage:scene.info.coverage,
    large:format==='LFB2'||format==='LFD2'},crc)
  if(spatial||!scene.info.cost)return Object.freeze({...scene,...codec})
  // PN01 plans commands without allocating a destination or drawing rows.
  const planner=format==='PN01'?await scene.createRenderer({spanCacheBytes:0}):null
  return portable(scene,codec,planner,options.limits?.maxPixels??3440*1440)
}

function portable(scene,codec,planner,maxPixels){
  let closed=false
  const exceeded=message=>Object.assign(RangeError(message),{code:'PP_WORK_LIMIT'})
  function check(request={},limits={},playback=false){
    if(closed)throw Error('Scene closed')
    const q=codec.restore(codec.save(request))
    const pixels=q.outputWidth*q.outputHeight
    if(pixels>maxPixels)throw exceeded('View exceeds the resident pixel budget')
    const passes=checkGrid(scene.info,q.viewport.width,q.viewport.height,q.outputWidth,q.outputHeight)
    const outputBytes=4*pixels
    const {maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans}=scene.info.cost
    const work=planner?{scope:playback?'playback':'request',outputBytes,
      ...(playback?planner.playback(q):planner.estimate(q))}:
      {scope:'scene',outputBytes,maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans}
    if(scene.info.maxGridStrips>1)work.gridStrips=passes
    if(!limits||![null,Object.prototype].includes(Object.getPrototypeOf(limits)))
      throw RangeError('Invalid work limits')
    for(const [name,value] of Object.entries(limits)){
      if(!Object.hasOwn(work,name)||name==='scope'||!Number.isSafeInteger(value)||value<0)
        throw RangeError('Invalid work limit '+name)
      if(work[name]>value)throw exceeded('View exceeds '+name)
    }
    return work
  }
  function fitPlayback(request={},limits={}){
    if(closed)throw Error('Scene closed')
    const q=codec.restore(codec.save(request))
    const {outputWidth:w,outputHeight:h}=q
    // Each lattice has different pixel centres. Check independently, with
    // sixteenth steps for normal sizes and a geometric tail down to 1x1.
    let previous
    for(let n=16;n>0;n=n>1?n-1:n/2){
      const outputWidth=Math.max(1,Math.round(w*n/16))
      const outputHeight=Math.max(1,Math.round(h*n/16))
      const pixels=outputWidth*outputHeight
      if(pixels===previous)continue
      previous=pixels
      const candidate={...q,outputWidth,outputHeight}
      try{return {request:candidate,work:check(candidate,limits,true)}}
      catch(e){if(e.code!=='PP_WORK_LIMIT')throw e}
      if(pixels===1)break
    }
    throw exceeded('No playback grid fits the work budget')
  }
  // The host chooses the pair. Verify the record against its original
  // edition before creating a request bound to the destination.
  function transferView(base,record,limits={}){
    const from=base.info,to=scene.info
    if(from.profile!=='layers'||to.profile!=='layers'||
       ['width','height','hz','title'].some(k=>from[k]!==to[k])||
       from.clocks.length!==to.clocks.length||from.clocks.some((name,i)=>name!==to.clocks[i]))
      throw RangeError('Incompatible layered editions')
    const request=base.restore(record)
    const work=check(request,limits,true)
    return {request,work}
  }
  return Object.freeze({...scene,...codec,fitPlayback,transferView,
    preflight:(q,limits)=>check(q,limits),
    preflightPlayback:(q,limits)=>check(q,limits,true),
    close(){closed=true;planner?.close();scene.close()}})
}

// A saved view can cap the host's reservation before opening media.
// This never replaces scene.restore(), which also checks identity and clocks.
export function outputLimit(record){
  const invalid=()=>{throw RangeError('Invalid or incompatible PR01 request')}
  if(!(record instanceof Uint8Array)||record.length<48||record.length>3632||(record.length-48)%56)invalid()
  const v=new DataView(record.buffer,record.byteOffset,record.length)
  const width=v.getUint32(36,true),height=v.getUint32(40,true)
  if(v.getUint32(0,false)!==0x50523031||!width||!height||width>3440||height>1440||
    v.getUint32(record.length-4,true)!==crc(record.subarray(0,-4)))invalid()
  return width*height
}
