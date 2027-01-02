// Lifeblood host contract. No DOM, I/O, wall clock or implicit playback.
import {prepareMedia,checkGrid} from './media/index.mjs'
import {openProgram,transfer} from './program.mjs'

const MAX=(1n<<64n)-1n
function sample(value=0n){
  if(Number.isSafeInteger(value))value=BigInt(value)
  if(typeof value!=='bigint'||value<0n||value>MAX)throw RangeError('Expected u64 sample')
  return value
}
export {checkGrid}
// LFB2 and its transport hold canvases up to 1,048,576 on an edge.
const wide=format=>format==='LFB2'||format==='LFD2'
function checkedView(info,r,canvas,limit){
  const {x=0,y=0,width=info.width,height=info.height}=r.viewport??{}
  const w=r.outputWidth??canvas?.width??width,h=r.outputHeight??canvas?.height??height
  if(![x,y,width,height,w,h].every(Number.isSafeInteger)||x<0||y<0||width<1||height<1||
      x+width>info.width||y+height>info.height||w<1||h<1||w>Math.max(3440,wide(info.format)?info.width:0)||
      h>Math.max(1440,wide(info.format)?info.height:0)||w*h>limit||
      (canvas&&(canvas.width!==w||canvas.height!==h)))throw RangeError('Invalid viewport or output')
  const strips=checkGrid(info,width,height,w,h)
  return {x,y,width,height,w,h,strips}
}
function visibility(clocks,r){
  let hidden=0n
  if(r.hidden!==undefined){
    if(!Array.isArray(r.hidden)||r.hidden.length>clocks.length)throw RangeError('Invalid hidden clocks')
    for(const name of r.hidden){
      const slot=clocks.indexOf(name)
      if(slot<0)throw RangeError('Unknown hidden clock')
      hidden|=1n<<BigInt(slot)
    }
  }
  return hidden
}
function turns(program,clocks,r){
  const t=sample(r.sample)
  if(!r.phases&&!r.palette&&!r.hidden)return null
  const overrides=r.phases??{}
  if(typeof overrides!=='object'||Array.isArray(overrides)||
    Object.keys(overrides).some(key=>!clocks.includes(key)))throw RangeError('Unknown phase')
  return program.schedule.map(([d,s,o],i)=>Object.hasOwn(overrides,clocks[i])?
    overrides[clocks[i]]:[(t*BigInt(s)+BigInt(o))%BigInt(d),d])
}
// Compatibility with players built before the Blood bounds export.
function legacySummary(p){
  const words=new Uint32Array(p.copyProgram().buffer)
  const stride=words[0]===0x3242464c?p.width:1720
  let at=8+3*p.clockCount+54*words[6]
  const bounds=p.layers.map(({clock,poses})=>{
    const base=at+3
    const boxes=poses>1&&poses<=4096?new Uint16Array(poses*4):null
    let x0=p.width,x1=0,y0=p.height,y1=0,spans=0,pixels=0
    for(let i=0;i<poses;i++){
      const end=words[base+i+1]
      spans=Math.max(spans,(end-words[base+i])/2)
      let count=0,l=p.width,t=p.height,r=0,b=0
      for(let j=words[base+i];j<end;j+=2){
        const x=words[j]%stride,y=Math.floor(words[j]/stride),length=words[j+1]-words[j]
        count+=length
        l=Math.min(l,x);t=Math.min(t,y)
        r=Math.max(r,x+length);b=Math.max(b,y+1)
      }
      x0=Math.min(l,x0);y0=Math.min(t,y0)
      x1=Math.max(r,x1);y1=Math.max(b,y1)
      if(boxes)boxes.set([l,t,r,b],4*i)
      pixels=Math.max(pixels,count)
    }
    at=words[base+poses]
    return {clock,poses,boxes,x0,x1,y0,y1,spans,writes:pixels,runWords:at-words[base]}
  })
  return {bounds,prelude:words,programBytes:words.byteLength}
}
function inspect(p,large,maxPixels){
  const {prelude:words,bounds:layers,programBytes}=p.summary??legacySummary(p)
  let maxSpans=0,maxPainted=0,maxWakeEdges=2*words[6],maxWakeSpans=0
  for(const layer of layers){
    maxSpans+=layer.spans
    maxPainted+=layer.writes
    if(layer.poses>1){
      maxWakeEdges+=layer.poses
      maxWakeSpans+=layer.runWords
    }
  }
  // A large canvas has no source buffer. One draw writes at most its
  // background and each layer over the largest grid this host allows.
  const grid=Math.min(p.width*p.height,maxPixels)
  const cost=Object.freeze({maxSpans,maxWakeEdges,maxWakeSpans,programBytes,
    maxSourceWrites:large?grid+Math.min(maxPainted,grid*layers.length):p.width*p.height+maxPainted,
    sourceBytes:large?0:p.width*p.height*4})
  const edges=p.schedule.map(()=>new Set())
  for(let i=0;i<words[6];i++){
    const at=8+3*p.clockCount+54*i,slot=words[at],d=BigInt(p.schedule[slot][0])
    for(const j of [1,3]){
      const b=BigInt(words[at+j+1])
      edges[slot].add(Number((d*BigInt(words[at+j])+b-1n)/b))
    }
  }
  return {layers,cost,events:sorted(edges)}
}
// Damage in world pixels between two default-clock draws. Both the old
// and new pose can expose lower layers. Occlusion only enlarges this bound.
function damage(index,p,a,b){
  let left=p.width,top=p.height,right=0,bottom=0
  for(const {clock,poses,boxes,x0,y0,x1,y1} of index.layers){
    if(clock===null||poses===1)continue
    const [d,s,o]=p.schedule[clock].map(BigInt)
    const from=Number(((a*s+o)%d)*BigInt(poses)/d)
    const to=Number(((b*s+o)%d)*BigInt(poses)/d)
    if(from===to)continue
    // Large pose tables fall back to their all-time extent.
    if(!boxes){
      left=Math.min(left,x0);top=Math.min(top,y0)
      right=Math.max(right,x1);bottom=Math.max(bottom,y1)
      continue
    }
    for(const i of [from*4,to*4]){
      left=Math.min(left,boxes[i]);top=Math.min(top,boxes[i+1])
      right=Math.max(right,boxes[i+2]);bottom=Math.max(bottom,boxes[i+3])
    }
  }
  return right?{x:left,y:top,width:right-left,height:bottom-top}:null
}
function sorted(edges){
  return edges.map(set=>Uint32Array.from(set).sort())
}
function boundaries(p,index,v){
  const edges=p.schedule.map(()=>new Set())
  for(const [layer,{clock,poses,x0,x1,y0,y1}] of index.layers.entries()){
    if(clock===null||poses===1||x1<=v.x||x0>=v.x+v.width||y1<=v.y||y0>=v.y+v.height)continue
    for(let i=0;i<poses;i++){
      if(p.poseDiffers(layer,i,v))edges[clock].add(Math.ceil(i*p.schedule[clock][0]/poses))
    }
  }
  return sorted(edges)
}
// Binary search the next crossing along the shorter signed clock step.
// A forward step leaves an edge at n behind. A reverse step crosses it.
function distanceToEdge(edges,n,d,forward){
  if(!edges.length)return Infinity
  let lo=0,hi=edges.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(edges[mid]<=n)lo=mid+1
    else hi=mid
  }
  if(forward)return (lo<edges.length?edges[lo]:edges[0]+d)-n
  return n-(lo?edges[lo-1]:edges[edges.length-1]-d)+1
}
function deadline(p,edges,clocks,r,events){
  const t=sample(r.sample)
  const hidden=visibility(clocks,r)
  let next=MAX+1n
  for(let i=0;i<edges.length;i++){
    const [d,s,o]=p.schedule[i]
    if(!s||Object.hasOwn(r.phases??{},clocks[i]))continue
    const n=Number((t*BigInt(s)+BigInt(o))%BigInt(d))
    const forward=s<=d/2
    let distance=events?distanceToEdge(events[i],n,d,forward):Infinity
    if(!(hidden&(1n<<BigInt(i))))distance=Math.min(distance,distanceToEdge(edges[i],n,d,forward))
    if(distance===Infinity)continue
    const when=t+BigInt(Math.ceil(distance/(forward?s:d-s)))
    if(when<next)next=when
  }
  return next>MAX?null:next
}
export async function open(input,options){
  return load(input,options)
}

export async function openIdentified(input,options){
  const identity={}
  const scene=await load(input,options,identity)
  return {scene,...identity}
}

// Both Blood builds declare one private wasm32 memory with 17 initial
// pages. Pin its maximum before instantiation so even blood_alloc inside
// Wasm cannot exceed the host limit. Reject unfamiliar layouts. This
// operates only on the host's runtime, never executable bytes from media.
function cappedModule(bytes,max){
  if(max===undefined)return bytes
  const pages=Math.floor(max/65536)
  const encoded=[]
  for(let n=pages;n;n>>>=7)encoded.push((n&127)|(n>127?128:0))
  let pos=8
  while(pos<bytes.length){
    const start=pos,id=bytes[pos++]
    let length=0,shift=0,b
    do{
      if(pos>=bytes.length||shift>28)throw RangeError('Invalid decoder section')
      b=bytes[pos++]
      length+=(b&127)*2**shift
      shift+=7
    }while(b&128)
    if(id===5){
      if(length!==3||bytes[pos]!==1||bytes[pos+1]!==0||bytes[pos+2]!==17)break
      const header=[5,3+encoded.length,1,1,17,...encoded]
      const out=new Uint8Array(start+header.length+bytes.length-pos-length)
      out.set(bytes.subarray(0,start))
      out.set(header,start)
      out.set(bytes.subarray(pos+length),start+header.length)
      return out
    }
    pos+=length
  }
  throw RangeError('Unsupported decoder memory layout')
}

async function load(input,{limits={},life,indexed,indexedScanout,indexedScratch='fixed',privateRenderer=false,yieldValidation,expandLayer,backend,ground,patches=false}={},identity){
  if(ground!==undefined){
    if(!(ground instanceof Uint8Array||ground instanceof Uint8ClampedArray)||ground.length>1720*720*4)
      throw RangeError('Invalid ground size')
    ground=new Uint8Array(ground)
  }
  const maxPixels=limits.maxPixels??3440*1440
  if(!Number.isSafeInteger(maxPixels)||maxPixels<1)throw RangeError('Invalid output budget')
  const {maxPixels:_,maxLinearBytes,maxGridPixels,maxGridStrips,maxSpans=64000000,maxSourceWrites=66000000,maxEdges,maxSpanCacheBytes,maxWakeEdges,maxWakeSpans,...policy}=limits
  if(![maxSpans,maxSourceWrites].every(n=>Number.isSafeInteger(n)&&n>=0))throw RangeError('Invalid work budget')
  if(maxGridPixels!==undefined&&(!Number.isSafeInteger(maxGridPixels)||maxGridPixels<1||
      maxGridPixels>131072||indexedScanout||indexed===undefined))
    throw RangeError('Grid budget requires indexed CPU and 1..131072 cells')
  if(maxGridStrips!==undefined&&(maxGridPixels===undefined||!Number.isInteger(maxGridStrips)||
    maxGridStrips<1||maxGridStrips>64))throw RangeError('Expected compact grid and 1..64 strips')
  if(!['fixed','adaptive'].includes(indexedScratch))throw RangeError('Unknown indexed scratch policy')
  if(maxLinearBytes!==undefined){
    if(!privateRenderer||indexedScanout)throw RangeError('Linear budget requires private CPU playback')
    if(!Number.isSafeInteger(maxLinearBytes)||maxLinearBytes<17*65536||maxLinearBytes>2**32)
      throw Object.assign(RangeError('Invalid decoder memory budget'),{code:'PP_WORK_LIMIT'})
  }
  const decoder=async runtime=>cappedModule(new Uint8Array(typeof runtime==='function'?await runtime():runtime),maxLinearBytes)
  const dynamic=indexedScratch==='adaptive'&&!indexedScanout
  const capacity=indexedScanout?1720*720:Math.min(maxPixels,maxGridPixels??maxPixels)
  let indexedModule
  const stream=indexed===undefined?null:async source=>{
    if((policy.maxWidth??1720)<1720||(policy.maxHeight??720)<720)
      throw RangeError('World exceeds limits')
    const {openIndexedStream}=await import('./indexed.mjs')
    indexedModule??=await decoder(indexed)
    return openIndexedStream(indexedModule,source,capacity,dynamic)
  }
  const streamLayer=privateRenderer?async(size,readInto,replay)=>{
    const module=await decoder(life)
    const mode=patches==='auto'?'view':patches
    if(mode==='view'&&limits.maxPixels===undefined)throw RangeError('Projected patches require an explicit maxPixels')
    const options={patches:mode,maxPixels,privateRenderer}
    const first=await openProgram(module,size,ground,{...options,summarize:true,readInto,yieldValidation})
    const reopen=(_,check,snapshot,pause)=>openProgram(module,size,snapshot?.data??ground,{
      ...options,yieldValidation:pause,groundRevision:snapshot?.revision??0,readInto:dst=>replay(dst,check,pause)})
    return {first,reopen}
  }:null
  let {media,panorama,first,reopen,wireBytes}=await prepareMedia(input,policy,
    {maxSourceWrites:limits.maxSourceWrites,maxPixels,maxEdges,maxSpanCacheBytes},identity,stream,streamLayer,yieldValidation,expandLayer)
  if(maxLinearBytes!==undefined&&media.profile!=='layers'&&!(media.profile==='indexed'&&indexed!==undefined))
    throw RangeError('Linear budget requires private CPU playback')
  if(maxGridPixels!==undefined&&media.profile!=='indexed')
    throw RangeError('Grid budget requires indexed CPU')
  if(maxWakeEdges!==undefined||maxWakeSpans!==undefined){
    if(media.profile!=='layers'&&!(media.profile==='indexed'&&indexed!==undefined))throw RangeError('Wake limits require a layered scene or indexed CPU')
    for(const n of [maxWakeEdges,maxWakeSpans])
      if(n!==undefined&&(!Number.isSafeInteger(n)||n<0))throw RangeError('Invalid wake budget')
  }
  const indexedPatches=media.profile==='indexed'&&indexed!==undefined&&!indexedScanout&&
    (patches==='auto'||patches==='view')&&limits.maxPixels!==undefined
  // Large canvases are drawn a view at a time, by large.mjs.
  const large=wide(media.format)
  if(large&&ground)throw RangeError('Ground requires a canvas up to 1720 × 720')
  if(patches==='auto')patches=media.profile==='layers'||indexedPatches?'view':false
  if(patches==='view'&&!indexedPatches&&(media.profile!=='layers'||limits.maxPixels===undefined))
    throw RangeError('Projected patches require layers or indexed CPU and an explicit maxPixels')
  if(ground&&media.profile!=='layers')throw Error('Ground requires layers')
  if(panorama&&limits.maxSpans!==undefined)throw RangeError('Span limit requires layered or indexed media')
  if(panorama)return panorama
  if(maxEdges!==undefined)throw RangeError('Edge limit requires PN01')
  let {bytes,...details}=media
  const clocks=Object.freeze([...details.clocks])
  const layers=details.profile==='layers'
  const cpuIndexed=details.profile==='indexed'&&indexed!==undefined
  const runtime=layers?life:cpuIndexed?indexed:null
  const wasm=!first&&(layers||cpuIndexed)?await decoder(runtime):null
  const openWide=large?async()=>(await import('./large.mjs')).openLarge(wasm,bytes):null
  // Share the first renderer's immutable layer bounds across all views.
  if(large)first=await openWide()
  else if(layers&&!first)first=await openProgram(wasm,bytes,ground,{patches,summarize:true,maxPixels,privateRenderer,yieldValidation})
  let create=reopen??openWide??(layers?(_,check,snapshot,pause)=>openProgram(wasm,bytes,snapshot?.data??ground,
    {patches,maxPixels,privateRenderer,yieldValidation:pause,groundRevision:snapshot?.revision??0}):cpuIndexed?
    async(_,check,snapshot,pause)=> (await import('./indexed.mjs')).openIndexed(wasm,bytes,capacity,dynamic,pause):null)
  if(!first)first=create?await create():null
  if(maxLinearBytes!==undefined&&first.memory.maxLinearBytes>maxLinearBytes)
    throw Object.assign(RangeError('Decoder scratch exceeds linear budget'),{code:'PP_WORK_LIMIT'})
  // A shared index owns its expanded words. No future view reopens the input.
  if(layers&&first.memory?.shared){
    // One synchronous Wasm workspace, independent destinations and deadlines.
    const shared=first
    create=()=>shared
    media=null
    bytes=null
  }
  if(first?.another&&!privateRenderer){media=null;bytes=null;create=first.another}
  const index=layers?inspect(first,large,maxPixels):null
  if(maxGridStrips>1&&!first.strips)throw RangeError('Missing Blood strip support')
  const cost=index?.cost??first?.cost??null
  const info=Object.freeze({...details,...(privateRenderer&&(cpuIndexed||layers)?{retainedSourceBytes:wireBytes}:{}),...(maxGridPixels===undefined?{}:{maxGridPixels:capacity,...(maxGridStrips===undefined?{}:{maxGridStrips})}),...(cpuIndexed||layers?{memory:first.memory}:{}),hz:cpuIndexed?first.hz:details.hz,clocks,
    cost:maxGridStrips>1?Object.freeze({...cost,maxSpans:cost.maxSpans*maxGridStrips}):cost})
  if(!create&&!backend)throw Error('Missing backend for '+info.profile)
  if(info.cost&&(info.cost.maxWakeEdges>maxWakeEdges||info.cost.maxWakeSpans>maxWakeSpans))
    throw Object.assign(RangeError('Exceeds wake budget'),{code:'PP_WORK_LIMIT'})
  if(info.cost&&(info.cost.maxSpans>maxSpans||info.cost.maxSourceWrites>maxSourceWrites))
    throw Object.assign(RangeError('Exceeds draw budget'),{code:'PP_WORK_LIMIT'})
  if(cpuIndexed&&indexedScanout){
    create=first.display(await indexedScanout())
    first=null
    media=null
    bytes=null
  }
  let closed=false
  return Object.freeze({info,close(){closed=true;first=null;create=null},
    async createRenderer({canvas,indexedCanvasOnly=false}={}){
      if(closed)throw Error('Scene closed')
      let p=first
      first=null
      if(!p)p=create?await create(canvas):await backend(media,canvas)
      const software=!!create&&!p.gl
      const context=software&&canvas?canvas.getContext('2d',{alpha:false}):null
      if(software&&canvas&&!context){p.close?.();throw Error('Canvas unavailable')}
      let image,window,edges,borrowed,frame,rects
      const privateCPU=layers?!p.memory.shared:cpuIndexed&&!indexedScanout&&(privateRenderer||!p.another)
      let parked,restoring=false
      function live(){if(!p)throw Error(parked?'Renderer suspended':'Renderer closed')}
      function release(){
        p?.close?.()
        p=image=borrowed=frame=window=edges=null
      }
      // Only private CPU arenas are releasable. The scene owns the input,
      // the host owns the canvas and request, and edits belong to this view.
      function suspend(){
        live()
        if(closed)throw Error('Scene closed')
        const bytes=p.memory.linearBytes
        const snapshot=ground&&p.groundRevision?p.groundPatch(-1):null
        parked={create,snapshot}
        release()
        return bytes
      }
      async function resume({signal,yieldValidation}={}){
        if(restoring)throw Error('Restore already in progress')
        if(!parked)throw Error(p?'Renderer already active':'Renderer closed')
        function checkpoint(){
          if(!parked)throw Error('Renderer closed')
          signal?.throwIfAborted()
        }
        let next
        restoring=true
        try{
          checkpoint()
          const pause=yieldValidation&&async function(){
            checkpoint()
            await yieldValidation()
            checkpoint()
          }
          next=await parked.create(canvas,checkpoint,parked.snapshot,pause)
          checkpoint()
          p=next
          parked=next=null
        }finally{
          restoring=false
          next?.close?.()
        }
      }
      function projected(r,adaptive,report=false){
        if(r.dusk!==undefined)throw RangeError('Unsupported patch input')
        if(indexedPatches&&(r.palette||r.hidden!==undefined||Object.keys(r.phases??{}).length))
          throw RangeError('Unsupported indexed input')
        const v=checkedView(info,r,canvas,maxPixels)
        const result=indexedPatches?{...p.patch(sample(r.sample),v,adaptive)}:p.project(sample(r.sample),turns(p,clocks,r),r.palette,visibility(clocks,r),v,null)
        borrowed=result.rgba.buffer
        image=null
        if(context||report){
          try{result.fullUpload=presentPatch(context,result,rects??=new Uint16Array(128))}
          catch(error){p.invalidate();throw error}
        }
        return result
      }
      function trimScratch(maxExtraBytes=Number.MAX_SAFE_INTEGER){
        live()
        const released=p.trim(maxExtraBytes)
        if(released)image=borrowed=frame=null
        return released
      }
      return Object.freeze({
        close(){parked=null;release()},
        get suspended(){return !!parked},
        suspend:privateCPU?suspend:undefined,
        resume:privateCPU?resume:undefined,
        get memory(){live();return p.memory},
        get reclaimableBytes(){live();return p.scratchBytes??0},
        // Grow the Wasm tail while the previous canvas is still intact.
        // Hosts must discard borrowed views before reserving another grid.
        reserveView:p.reserveView?function(request,patch=false){
          live()
          const view=checkedView(info,request,null,maxPixels)
          p.reserveView(view,patch)
        }:undefined,
        trimScratch:p.trim?trimScratch:undefined,
        trimIndexed:cpuIndexed&&p.trim?trimScratch:undefined,
        updateGround(rect,value){
          live()
          if(!layers)throw Error('Ground requires layers')
          p.updateGround(rect,value)
        },
        spanSource(){
          live()
          if(!layers||large||canvas)throw RangeError('Expected a headless layered renderer')
          return {width:info.width,height:info.height,bytes:index.cost.programBytes,ground:!!ground,
            foundation:p.foundation,
            vertexPlan(first){live();return p.vertexPlan(first)},
            copyVertices(first){live();return p.copyVertices(first)},
            copyFoundation(){live();return p.copyFoundation()},
            copyProgram(){live();return p.copyProgram()},
            groundPatch(since){live();return p.groundPatch(since)},
            select(r={}){
              live()
              if([r.viewport,r.outputWidth,r.outputHeight,r.dusk].some(v=>v!==undefined))
                throw RangeError('Resident spans require source-size output')
              return p.spans(sample(r.sample),turns(p,clocks,r)??undefined,visibility(clocks,r),r.palette)
            }}
        },
        invalidate(){
          live()
          if(!indexedPatches&&(!patches||!layers))throw Error('Expected retained playback')
          p.invalidate()
        },
        updateView:patches==='view'?function(r={}){
          live()
          return projected(r,indexedPatches,true)
        }:undefined,
        updateIndexed(r={}){
          live()
          if(!indexedPatches)throw Error('Expected retained indexed playback')
          return projected(r,true)
        },
        patch(r={}){
          live()
          if(patches==='view')return projected(r,false)
          if(!patches||!layers||(canvas&&patches!==true)||[r.viewport,r.outputWidth,r.outputHeight,r.palette,r.dusk].some(v=>v!==undefined))
            throw RangeError('Open a layered scene with patches and use source-size output')
          if((canvas&&(canvas.width!==info.width||canvas.height!==info.height))||info.width*info.height>maxPixels)
            throw RangeError('Patch requires a source-sized destination within the pixel limit')
          const result=p.patch(sample(r.sample),turns(p,clocks,r)??undefined,visibility(clocks,r))
          borrowed=result.rgba.buffer
          if(context){
            try{presentPatch(context,{...result,width:info.width,height:info.height},rects??=new Uint16Array(128))}
            catch(error){p.invalidate();throw error}
          }
          return result
        },
        setGround(value){
          live()
          if(!layers)throw Error('Ground requires layers')
          p.setGround(value)
        },
        damage(from,to){
          live()
          if(!layers)throw Error('Damage requires a layered scene')
          return damage(index,p,sample(from),sample(to))
        },
        nextChange(r={},includeEvents=true){
          live()
          const v=checkedView(info,r,canvas,maxPixels)
          if(layers){
            if(!window||window.x!==v.x||window.y!==v.y||window.width!==v.width||
               window.height!==v.height||window.w!==v.w||window.h!==v.h){
              edges=boundaries(p,index,v)
              window=v
            }
            return deadline(p,edges,clocks,r,includeEvents?index.events:null)
          }
          const t=sample(r.sample)
          if(cpuIndexed)return p.next(t,v)
          return t===MAX?null:t+1n
        },
        events(r={}){
          live()
          if(!layers)return []
          const ratios=turns(p,clocks,r)
          return ratios?p.eventsAtPhases(ratios):p.events(sample(r.sample))
        },
        draw(r={},target){
          live()
          const t=sample(r.sample),v=checkedView(info,r,canvas,maxPixels)
          if(r.dusk!==undefined&&(info.renderer!=='mail'||!Number.isInteger(r.dusk)||r.dusk<0||r.dusk>65535))
            throw RangeError('Dusk requires the mail profile and an unsigned 16-bit value')
          if(cpuIndexed&&(r.palette||r.hidden!==undefined||Object.keys(r.phases??{}).length))
            throw RangeError('Unsupported indexed input')
          if(!software){
            v.dusk=r.dusk??0
            if(target||r.phases||r.palette||r.hidden!==undefined)throw Error('Unsupported GPU target or inputs')
            return p.draw(t,v)
          }
          if(target!==undefined&&(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||
            target.buffer===borrowed||target.byteLength<v.w*v.h*4))throw RangeError('Expected caller-owned RGBA8 output')
          if(indexedPatches)p.invalidate()
          const ratios=layers?turns(p,clocks,r):null
          const hidden=visibility(clocks,r)
          const full=!v.x&&!v.y&&v.w===info.width&&v.h===info.height&&v.width===v.w&&v.height===v.h
          // A packed Blood grid can be submitted synchronously before any
          // growth detaches its memory. Keep ordinary borrowed results intact.
          const presentOnly=indexedCanvasOnly&&cpuIndexed&&context&&!target
          if(presentOnly&&full&&v.strips===1&&typeof ImageData==='function'){
            const src=p.draw(t,v)
            borrowed=src.buffer
            context.putImageData(new ImageData(src,v.w,v.h),0,0)
            return
          }
          if(context&&(!image||image.width!==v.w||image.height!==v.h))image=context.createImageData(v.w,v.h)
          let dst=target??image?.data
          if(v.strips>1){
            dst??=new Uint8ClampedArray(v.w*v.h*4)
            p.strips(t,v,dst)
          }else if(layers&&(p.memory?.shared||p.memory?.projected)){
            if(!dst&&full){
              frame??=new Uint8ClampedArray(v.w*v.h*4)
              dst=frame
              borrowed=frame.buffer
            }
            dst??=new Uint8ClampedArray(v.w*v.h*4)
            p.project(t,ratios,r.palette,hidden,v,dst)
          }else{
            const src=cpuIndexed?p.draw(t,v):ratios?p.drawPhases(ratios,r.palette,hidden):p.draw(t)
            borrowed=src.buffer
            if(!dst&&full)return src
            dst??=new Uint8ClampedArray(v.w*v.h*4)
            transfer(src,v.pitch??p.width,v,dst)
          }
          if(context){
            if(image.data!==dst)image.data.set(dst.subarray(0,image.data.length))
            context.putImageData(image,0,0)
          }
          if(!presentOnly)return dst
        }
      })
    }
  })
}
// Combine horizontal runs. A busy view submits one frame instead of
// spending unbounded time crossing the canvas API for isolated cells.
function presentPatch(context,result,rects){
  const {rgba,width,height,columns,rows,blocks}=result
  result.uploadCalls=result.uploadPixels=0
  function full(){
    result.uploadCalls=1
    result.uploadPixels=width*height
    if(context)context.putImageData(new ImageData(rgba,width,height),0,0)
    return true
  }
  if(!blocks)return full()
  // Plan the entire submission before touching Canvas. One narrow
  // rectangle can cover 180 block rows and still need only one call.
  let used=0
  function matches(y,left,right){
    const row=y*columns
    if((left&&blocks[row+left-1])||(right<columns&&blocks[row+right]))return false
    for(let i=left;i<right;i++)if(!blocks[row+i])return false
    return true
  }
  for(let y=0;y<rows;y++){
    for(let x=0;x<columns;){
      if(!blocks[y*columns+x]){x++;continue}
      const start=x++
      while(x<columns&&blocks[y*columns+x])x++
      if(y&&matches(y-1,start,x))continue
      let end=y+1
      while(end<rows&&matches(end,start,x))end++
      const w=Math.min(width,x*8)-start*8,h=Math.min(height,end*8)-y*8
      if(used===rects.length||w*h===width*height)return full()
      rects[used++]=start*8
      rects[used++]=y*8
      rects[used++]=w
      rects[used++]=h
      result.uploadCalls++
      result.uploadPixels+=w*h
    }
  }
  if(context&&used){
    const image=new ImageData(rgba,width,height)
    for(let i=0;i<used;i+=4)
      context.putImageData(image,0,0,rects[i],rects[i+1],rects[i+2],rects[i+3])
  }
  return false
}

export const Phasepaint=Object.freeze({open})
