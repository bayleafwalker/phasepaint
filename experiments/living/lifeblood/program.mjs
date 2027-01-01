// The same Blood index, event evaluator and ordered span renderer as Wayland.
// Copy the verified program into a private instance. Copy RGBA and event names out.
function sample(t){
  if(Number.isSafeInteger(t))t=BigInt(t)
  if(typeof t!=='bigint'||t<0n||t>0xffffffffffffffffn)throw RangeError('Expected unsigned 64-bit sample')
  return t
}

function integer(value,slot){
  if(typeof value==='bigint')return value
  if(Number.isSafeInteger(value))return BigInt(value)
  throw TypeError(`Clock ${slot} requires BigInt or safe integer components`)
}

function encode(ratios,clocks){
  if(!Array.isArray(ratios)||ratios.length!==clocks)
    throw RangeError(`Expected ${clocks} phase pairs in clock order`)
  const words=new Uint32Array(2*clocks)
  for(let i=0;i<clocks;i++){
    const pair=ratios[i]
    if(!Array.isArray(pair)||pair.length!==2)throw TypeError(`Clock ${i} requires [numerator, denominator]`)
    let n=integer(pair[0],i),d=integer(pair[1],i)
    if(d<=0n)throw RangeError(`Clock ${i} denominator must be positive`)
    n%=d
    if(n<0n)n+=d
    if(d>0xffffffffn){
      let a=n,b=d
      while(b)[a,b]=[b,a%b]
      n/=a
      d/=a
      if(d>0xffffffffn)throw RangeError(`Clock ${i} denominator exceeds u32 after reduction`)
    }
    words[2*i]=Number(n)
    words[2*i+1]=Number(d)
  }
  return words
}

// One bounded horizontal map per realm. It carries no scene or frame data.
// The indexed reader packages this same closure without the layer adapter.
export function makeTransfer(){
  const columns=new Uint16Array(3440)
  let mappedWidth=0,mappedOutput=0

  // Copy a checked source rectangle with integer pixel-centre sampling.
  return function transfer(src,stride,{x,y,width,height,w,h},dst){
    if(!x&&!y&&width===w&&height===h&&stride===w){Uint8Array.prototype.set.call(dst,src.length===w*h*4?src:src.subarray(0,w*h*4));return}
    if(w>columns.length||width>65535)throw RangeError('Invalid transfer width')
    const packed=(src.byteOffset|dst.byteOffset)%4===0
    const input=packed?new Uint32Array(src.buffer,src.byteOffset,Math.floor(src.byteLength/4)):null
    const output=packed?new Uint32Array(dst.buffer,dst.byteOffset,w*h):null
    if(mappedWidth!==width||mappedOutput!==w){
      for(let i=0;i<w;i++)columns[i]=Math.floor((2*i+1)*width/(2*w))
      mappedWidth=width
      mappedOutput=w
    }
    let previous=-1
    for(let j=0;j<h;j++){
      const row=(y+Math.floor((2*j+1)*height/(2*h)))*stride+x
      const base=j*w
      if(row===previous){
        Uint8Array.prototype.copyWithin.call(dst,base*4,(base-w)*4,base*4)
        continue
      }
      previous=row
      if(packed){
        for(let i=0;i<w;i++)output[base+i]=input[row+columns[i]]
      }else{
        for(let i=0;i<w;i++){
          const a=4*(row+columns[i]),b=4*(base+i)
          for(let k=0;k<4;k++)dst[b+k]=src[a+k]
        }
      }
    }
  }
}
export const transfer=makeTransfer()

// Keep metadata independent of the Wasm instance after the renderer closes.
function memoryInfo(stats,details){
  return Object.freeze({...details,get linearBytes(){return stats.linearBytes}})
}
// Isolate the temporary view from the live renderer closure. Even a
// detached typed array can keep a replaced Wasm memory reachable.
function eventNames(data,clocks,eventCount){
  return Array.from({length:eventCount},(_,i)=>{
    const at=8+3*clocks+54*i+5
    return String.fromCharCode(...data.subarray(at+1,at+1+data[at]))
  })
}

export function openTimeline(wasmBytes,decoded){
  return openProgram(wasmBytes,decoded,undefined,{timelineOnly:true})
}

export async function openProgram(wasmBytes,decoded,ground,{patches=false,summarize=false,maxPixels=3440*1440,groundRevision=0,privateRenderer=false,readInto,yieldValidation,timelineOnly=false}={}){
  // The trusted stream reader fills the final program region before indexing.
  const length=readInto?decoded:decoded?.length
  if((!readInto&&!(decoded instanceof Uint8Array))||!Number.isInteger(length)||length<32||length%4||length>33554432)
    throw Error('Invalid LFB1 byte length')
  const {module,instance}=await WebAssembly.instantiate(wasmBytes)
  let e=instance.exports
  e.__wasm_call_ctors?.()
  function grow(pages){
    try{return e.memory.grow(pages)}
    catch(error){
      if(error instanceof RangeError)error.code='PP_WORK_LIMIT'
      throw error
    }
  }
  const words=length/4
  // Reserve aligned space for the index, one event mask and up to 64 pairs.
  const aligned=Math.ceil(length/8)*8
  const base=grow(Math.ceil((aligned+129*8+8+64*8)/65536))*65536
  const table=base+aligned
  const destination=new Uint8Array(e.memory.buffer,base,length)
  if(readInto)await readInto(destination)
  else destination.set(decoded)
  // Yield only around complete Blood calls. The program and its index
  // are private until validation, admission and the final handoff finish.
  const cooperate=length>=1048576&&yieldValidation
  if(cooperate)await cooperate()
  if(!e.program_index(base,words,table,129))throw Error('Invalid LFB1 program')
  if(cooperate)await cooperate()
  const data=new Uint32Array(e.memory.buffer,base,words)
  const [,width,height,hz,clocks,,eventCount]=data
  const names=eventNames(data,clocks,eventCount)
  const mask=table+129*8,inputs=mask+8
  let phases,result
  // Layer offsets are validated by the Blood index. Slot zero is the
  // background. A palette may replace ink for one draw, including on LFD1.
  const offsets=new BigUint64Array(e.memory.buffer,table,data[5])
  const addresses=[7,...Array.from(offsets,Number)]
  // Describe the verified order, including empty layers. Never expose the live table.
  const layers=Object.freeze(addresses.slice(1).map(at=>Object.freeze({
    clock:data[at+1]===64?null:data[at+1],poses:data[at+2]
  })))
  const schedule=Object.freeze(Array.from({length:clocks},(_,i)=>
    Object.freeze(Array.from(data.subarray(8+i*3,11+i*3)))))
  const active=bits=>names.filter((_,i)=>bits&(1n<<BigInt(i)))
  const eventsAtPhases=ratios=>{
    const canonical=encode(ratios,clocks)
    phases.set(canonical)
    if(!e.program_events_phases(base,words,inputs,phases.length,mask,1))throw Error('Invalid phase vector')
    return active(result[0])
  }
  const timeline={width,height,hz,clockCount:clocks,layers,schedule,eventsAtPhases,
    events(t){
      return active(e.program_events(base,words,sample(t)))
    },
    // Let a host hold just one input, including on large seeks.
    phasesAt(t){
      const separate=Array.isArray(t)
      if(separate&&t.length!==clocks)throw RangeError('Expected one sample per clock')
      if(!separate)t=sample(t)
      return schedule.map(([d,step,offset],i)=>[
        e.phase(separate?sample(t[i]):t,d,step,offset)>>>0,d
      ])
    },
    evaluate(ratios){
      // Reuse the canonical vector checked for events. The slot export calls
      // the same life_slot as the painter, without touching its redraw table.
      const events=eventsAtPhases(ratios)
      const poses=layers.map(({clock,poses})=>clock===null?0:
        e.slot(phases[clock*2],phases[clock*2+1],poses)>>>0)
      return {poses,events}
    }
  }
  if(timelineOnly){
    phases=new Uint32Array(e.memory.buffer,inputs,2*clocks)
    result=new BigUint64Array(e.memory.buffer,mask,1)
    return Object.freeze(timeline)
  }
  const area=width*height
  if(ground!==undefined){
    if(!(ground instanceof Uint8Array||ground instanceof Uint8ClampedArray)||ground.length!==area*4)
      throw RangeError('Invalid ground size')
    for(let i=3;i<ground.length;i+=4)if(ground[i]!==255)throw RangeError('Expected opaque ground')
    if(!e.program_over)throw Error('Ground requires program_over')
  }
  // Drawing and tracing share scratch space. A full trace block can be
  // larger than the frame, so keep the retained ground beyond both.
  const traceBlock=4096
  const viewPatches=patches==='view'
  const projected=!!(ground?e.program_view:e.program_project)&&(!patches||viewPatches)
  if(viewPatches&&(!projected||!e.program_delta))throw Error('Missing projected patch support')
  if(!Number.isSafeInteger(maxPixels)||maxPixels<1)throw RangeError('Invalid projection limit')
  // An optional foundation is one byte per cell. The first layer starts
  // immediately after the clocks and events in the validated program.
  const foundationWords=!ground&&data[8+3*clocks+54*eventCount+1]===64?Math.ceil(area/4):0
  const capacityPixels=projected?Math.min(area,maxPixels):area
  const scratchWords=Math.max(capacityPixels,4*traceBlock,foundationWords)
  const columns=Math.ceil(width/8),rows=Math.ceil(height/8)
  // At each block-row count the shortest legal height permits the most columns.
  const history=viewPatches?Math.min(maxPixels,3440*1440):0
  let cells=patches&&!viewPatches?columns*rows:0
  for(let h=1;h<=Math.min(history,1440);h+=8){
    const w=Math.min(3440,Math.floor(history/h))
    cells=Math.max(cells,Math.ceil(w/8)*Math.ceil(h/8))
  }
  const batch=patches==='batch'
  if(batch&&!e.program_gather)throw Error('Missing cell gather support')
  // 16 records per texture row. Cap staging at one quarter of a frame.
  const capacity=batch?Math.floor(area/4160)*1040:0
  const sourceCells=history>=area&&area>=16384&&e.program_expand&&e.program_patch_filtered?columns*rows:0
  const pixels=grow(Math.ceil((scratchWords+(ground?area:0)+cells+capacity+sourceCells)/16384))*65536
  const under=pixels+scratchWords*4
  if(ground)new Uint8Array(e.memory.buffer,under,area*4).set(ground)
  ground=!!ground // The private Wasm plane now owns the pixels.
  const dirty=under+(ground?area*4:0)
  const staging=dirty+cells*4
  // Keep the resizable destination history last. Reserve only the masks
  // up front and reuse the arena when a later destination shrinks.
  const sourceDirty=staging+capacity*4
  const prior=sourceDirty+sourceCells*4
  const baseline=e.memory.buffer.byteLength
  const stats={linearBytes:baseline}
  let records,maskView,frame,bytes,header
  function bind(){
    const buffer=e.memory.buffer
    stats.linearBytes=buffer.byteLength
    records=new Uint32Array(buffer,staging,capacity)
    maskView=new Uint32Array(buffer,dirty,cells)
    frame=new Uint32Array(buffer,pixels,capacityPixels)
    bytes=new Uint8ClampedArray(buffer,pixels,capacityPixels*4)
    phases=new Uint32Array(buffer,inputs,2*clocks)
    result=new BigUint64Array(buffer,mask,1)
    header=new Uint32Array(buffer,base,words)
  }
  bind()
  function reserveHistory(count){
    const extra=prior+count*4-stats.linearBytes
    if(extra<=0)return
    grow(Math.ceil(extra/65536))
    // memory.grow detaches every old typed view, including the clock
    // inputs and event mask. Pixel results already live in host arrays.
    bind()
  }
  let lastWidth=0,lastHeight=0,lastCols=0,lastRows=0,display
  let rgba=patches&&!viewPatches?new Uint8ClampedArray(area*4):null
  const output=rgba?new Uint32Array(rgba.buffer):null
  let retained=false,previous=0n,pending=null,revision=groundRevision,edit=null
  const palette=Object.freeze(addresses.map(i=>header[i]))
  // Admission runs once before drawing. The largest summary is 8,197
  // words and fits in trace scratch. Retain only detached copies.
  let summary
  if(summarize&&e.program_bounds){
    const out=new Uint32Array(e.memory.buffer,pixels,scratchWords)
    const coords=new Uint16Array(e.memory.buffer,pixels+20,2*(scratchWords-5))
    const bounds=layers.map(({clock,poses},i)=>{
      const length=poses===1?5:5+2*poses
      if(length>out.length||!e.program_bounds(base,words,addresses[i+1],pixels,length))
        throw Error('Layer inspection failed')
      return {clock,poses,spans:out[0],writes:out[1],runWords:out[2],
        x0:out[3]&65535,y0:out[3]>>>16,x1:out[4]&65535,y1:out[4]>>>16,
        boxes:poses===1?null:coords.slice(0,4*poses)}
    })
    summary={bounds,prelude:header.slice(0,addresses[1]),programBytes:header.byteLength}
    if(cooperate)await cooperate()
  }
  const moving=layers.findIndex(layer=>layer.clock!==null)
  const fixed=moving<0?layers.length:moving
  const foundation=!ground&&fixed&&e.program_foundation?Object.freeze({
    layers:fixed,skipBytes:4*(moving<0?words:addresses[fixed+1])
  }):null
  function vertexPlan(first=0){
    if(!e.program_vertices||!Number.isInteger(first)||first<0||first>layers.length)
      throw RangeError('Invalid vertex plan')
    let count=0
    const offsets=layers.map(({poses},i)=>{
      if(i<first)return 0
      const base=addresses[i+1]+3
      const start=header[base],end=header[base+poses]
      const bias=4*count-2*start
      count+=(end-start)/2
      return bias
    })
    return {offsets,bytes:count*4}
  }
  function checkedInks(inks){
    if(inks===undefined)return
    if(!Array.isArray(inks)||inks.length!==palette.length)throw Error('Expected one opaque ink per palette entry')
    const values=Array.from(inks)
    if(values.some(c=>!Number.isInteger(c)||c<0xff000000||c>0xffffffff))throw Error('Invalid opaque ink')
    return values
  }
  const apply=inks=>{for(let i=0;i<addresses.length;i++)header[addresses[i]]=inks[i]}
  function paint(t){
    if(capacityPixels<area)throw RangeError("Full frame exceeds projection limit")
    retained=false
    if(!(ground?e.program_over(base,words,table,129,pixels,area,under,area,sample(t),inputs,0):
      e.program_draw(base,words,table,129,pixels,area,sample(t))))throw Error('Drawing failed')
  }
  function paintPhases(ratios,inks,hidden){
    if(capacityPixels<area)throw RangeError("Full frame exceeds projection limit")
    retained=false
    // Resolve caller getters before touching the shared phase vector.
    inks=checkedInks(inks)
    phases.set(encode(ratios,clocks))
    try{
      if(inks)apply(inks)
      if(hidden!==0n){
        if(!ground||!e.program_filtered||typeof hidden!=='bigint'||hidden<0n||hidden>>BigInt(clocks))
          throw RangeError('Expected grounded filter and valid clock mask')
        if(!e.program_filtered(base,words,table,129,pixels,area,under,area,0n,inputs,phases.length,hidden))
          throw Error('Filtered draw failed')
      }else if(!(ground?e.program_over(base,words,table,129,pixels,area,under,area,0n,inputs,phases.length):
        e.program_draw_phases(base,words,table,129,pixels,area,inputs,phases.length)))throw Error('Invalid phase vector')
    }finally{if(inks)apply(palette)}
  }
  function copyFrame(){
    rgba??=new Uint8ClampedArray(area*4)
    rgba.set(bytes)
    return rgba
  }
  function compose(t,ratios,hidden,ptr,size){
    const at=sample(t)
    if(ratios!=null)phases.set(encode(ratios,clocks))
    if(typeof hidden!=='bigint'||hidden<0n||hidden>>BigInt(clocks)||(hidden&&!ground))
      throw RangeError('Expected grounded filter and valid clock mask')
    const reset=retained?0:1
    const filtered=hidden||previous||pending
    if(filtered&&!e.program_patch_filtered)throw Error('Missing clock patch support')
    retained=false
    const length=ratios==null?0:phases.length
    if(filtered){
      const bounds=pending?BigInt(pending.x)|(BigInt(pending.y)<<16n)|
        (BigInt(pending.right)<<32n)|(BigInt(pending.bottom)<<48n):0n
      if(!e.program_patch_filtered(base,words,table,129,pixels,area,under,ground?area:0,at,
          inputs,length,ptr,size,reset,previous,hidden,bounds))throw Error('Filtered patch failed')
    }else if(!e.program_patch(base,words,table,129,pixels,area,under,ground?area:0,at,
        inputs,length,ptr,size,reset))throw Error('Patch failed')
    previous=hidden
    pending=null
    return reset
  }
  // Recreate only the resident program and its current ground. An edit
  // may still be pending in the compositor when the host pauses a view.
  function trim(maxExtraBytes){
    if(!Number.isSafeInteger(maxExtraBytes)||maxExtraBytes<0)throw RangeError('Invalid trim budget')
    const released=stats.linearBytes-baseline
    if(!released||baseline>maxExtraBytes)return 0
    const fresh=new WebAssembly.Instance(module).exports
    fresh.__wasm_call_ctors?.()
    if(fresh.memory.buffer.byteLength!==base)throw Error('Incompatible program layout')
    fresh.memory.grow((baseline-base)/65536)
    new Uint32Array(fresh.memory.buffer,base,words).set(header)
    if(!fresh.program_index(base,words,table,129))throw Error('Layer index rebuild failed')
    if(ground)new Uint8Array(fresh.memory.buffer,under,area*4).set(
      new Uint8Array(e.memory.buffer,under,area*4))
    e=fresh
    bind()
    retained=false
    previous=0n
    pending=null
    lastWidth=0
    display=rgba=null
    return released
  }
  const memory=memoryInfo(stats,{programBytes:words*4,
    maxLinearBytes:Math.max(baseline,65536*Math.ceil((prior+4*history)/65536)),
    shared:!ground&&!patches&&!privateRenderer,projected,capacityPixels,scratchBytes:scratchWords*4,historyBytes:history?4*(history+cells+sourceCells):0})
  return Object.freeze({...timeline,palette,summary,memory,
    eventNames:Object.freeze(names),
    reserveView:viewPatches?(v,patch)=>{
      if(patch){
        const count=v.w*v.h
        if(!Number.isSafeInteger(count)||count<1||count>history)throw RangeError('Invalid history size')
        reserveHistory(count)
      }
    }:undefined,
    trim:viewPatches?trim:undefined,
    get scratchBytes(){return stats.linearBytes-baseline},
    // Owned by this view until its next draw. Callers must not edit either array.
    patch(t,ratios,hidden=0n){
      if(viewPatches||!cells||!e.program_patch)throw Error('Open with patches enabled and a patch-capable player')
      const reset=compose(t,ratios,hidden,dirty,cells)
      if(batch){
        const result=reset?0:e.program_gather(pixels,area,dirty,cells,width,height,staging,capacity)
        const count=result?result-1:0
        if(!result)rgba.set(bytes)
        else{
          output.set(records.subarray(0,count*65))
          output.fill(0,count*65,Math.ceil(count/16)*1040)
        }
        retained=true
        return {rgba,dense:!result,count}
      }
      const blocks=maskView.slice()
      let changed=0
      for(let j=0;j<cells;j++)changed+=blocks[j]
      if(changed*8>cells)rgba.set(bytes)
      else if(changed)for(let j=0;j<cells;j++){
        if(!blocks[j])continue
        const x=(j%columns)*8,y=Math.floor(j/columns)*8
        const right=Math.min(width,x+8),bottom=Math.min(height,y+8)
        for(let v=y;v<bottom;v++){
          const row=v*width
          for(let u=x;u<right;u++)output[row+u]=frame[row+u]
        }
      }
      retained=true
      return {rgba,blocks,columns,rows}
    },
    invalidate(){retained=false;lastWidth=0},
    updateGround({x,y,width:w,height:h},value){
      if(!ground||![x,y,w,h].every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||x+w>width||y+h>height||
         !(value instanceof Uint8Array||value instanceof Uint8ClampedArray)||value.length!==w*h*4)
        throw RangeError('Invalid ground edit')
      for(let i=3;i<value.length;i+=4)if(value[i]!==255)throw RangeError('Expected opaque ground')
      const dest=new Uint8Array(e.memory.buffer,under,area*4)
      for(let i=0;i<h;i++)dest.set(value.subarray(i*w*4,(i+1)*w*4),4*((y+i)*width+x))
      edit={x,y,width:w,height:h}
      revision++
      if(retained){
        pending=pending?{x:Math.min(pending.x,x),y:Math.min(pending.y,y),
          right:Math.max(pending.right,x+w),bottom:Math.max(pending.bottom,y+h)}:{x,y,right:x+w,bottom:y+h}
      }
    },
    setGround(value){
      if(!ground||!(value instanceof Uint8Array||value instanceof Uint8ClampedArray)||value.length!==area*4)
        throw RangeError('Expected existing ground and matching size')
      for(let i=3;i<value.length;i+=4)if(value[i]!==255)throw RangeError('Expected opaque ground')
      new Uint8Array(e.memory.buffer,under,area*4).set(value)
      revision++
      edit=null
      retained=false
    },
    trace(x,y,start,count){
      retained=false
      const first=sample(start)
      if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=width||y>=height)
        throw RangeError('Point outside painting')
      if(!Number.isInteger(count)||count<1||count>1000000||first+BigInt(count)-1n>0xffffffffffffffffn)
        throw RangeError('Invalid trace range')
      // Reuse the private pixel page. Returned frames are held in a separate array.
      const trace=new BigUint64Array(2*count)
      for(let i=0;i<count;i+=traceBlock){
        const n=Math.min(traceBlock,count-i)
        if(!e.program_trace(base,words,table,129,x,y,first+BigInt(i),pixels,4*n))
          throw Error('Trace failed')
        trace.set(new BigUint64Array(e.memory.buffer,pixels,2*n),2*i)
      }
      return trace
    },
    foundation,
    vertexPlan,
    copyVertices(first=0){
      const {bytes}=vertexPlan(first)
      const result=new Uint32Array(bytes/4)
      let cursor=0
      retained=false
      for(let i=first;i<layers.length;i++){
        const at=addresses[i+1]+3,end=header[at+layers[i].poses]
        for(let start=header[at];start<end;){
          const n=Math.min((end-start)/2,scratchWords)
          if(!e.program_vertices(base+4*start,n*2,pixels,n))throw Error('Vertex packing failed')
          result.set(new Uint32Array(e.memory.buffer,pixels,n),cursor)
          cursor+=n
          start+=2*n
        }
      }
      return result
    },
    copyFoundation(){
      if(!foundation)return null
      retained=false
      const result=e.program_foundation(base,words,table,129,pixels,area)
      if(result!==fixed+1)throw Error('Incorrect static layer count')
      return new Uint8Array(e.memory.buffer,pixels,area).slice()
    },
    get groundRevision(){return revision},
    groundPatch(since){
      if(!ground||since===revision)return null
      const {x,y,width:w,height:h}=edit&&since===revision-1?edit:{x:0,y:0,width,height}
      const data=new Uint8Array(w*h*4)
      const plane=new Uint8Array(e.memory.buffer,under,area*4)
      for(let i=0;i<h;i++){
        const start=((y+i)*width+x)*4
        data.set(plane.subarray(start,start+w*4),i*w*4)
      }
      return {revision,x,y,width:w,height:h,data}
    },
    spans(t,ratios,hidden=0n,inks){
      if(!e.program_spans)throw Error('Missing resident span support')
      if(typeof hidden!=='bigint'||hidden<0n||hidden>>BigInt(clocks)||(hidden&&!ground))
        throw RangeError('Expected grounded filter and valid clock mask')
      inks=checkedInks(inks)
      if(ratios!==undefined)phases.set(encode(ratios,clocks))
      // The private trace scratch can always hold 64 triplets. Never
      // expose its backing buffer or leave a stale incremental surface.
      retained=false
      const n=layers.length*3
      if(!e.program_spans(base,words,table,129,sample(t),inputs,ratios===undefined?0:phases.length,
          hidden,pixels,n))throw Error('Span selection failed')
      const commands=new Uint32Array(e.memory.buffer,pixels,n).slice()
      if(inks)for(let i=0;i<layers.length;i++)commands[3*i+2]=inks[i+1]
      return {background:(inks??palette)[0],commands}
    },
    poseDiffers(layer,pose,{x,y,width,height,w,h}){
      if(!Number.isInteger(layer)||!layers[layer]||!Number.isInteger(pose)||pose<0||pose>=layers[layer].poses)
        throw RangeError('Invalid pose')
      if(!e.program_difference)return true // Older modules wake conservatively.
      const offsets=addresses[layer+1]+3
      const prior=pose===0?layers[layer].poses-1:pose-1
      return !!e.program_difference(base,words,header[offsets+prior],header[offsets+prior+1],
        header[offsets+pose],header[offsets+pose+1],x,y,width,height,w,h)
    },
    copyProgram(){return new Uint8Array(e.memory.buffer,base,4*words).slice()},
    draw(t){
      paint(t)
      return copyFrame()
    },
    drawPhases(ratios,inks,hidden=0n){
      paintPhases(ratios,inks,hidden)
      return copyFrame()
    },
    // The Wasm scratch never crosses the public boundary.
    // Read only the requested pixel centres before another view can draw.
    project(t,ratios,inks,hidden,view,target){
      const {x,y,width:w,height:h,w:cols,h:rows}=view
      const delta=viewPatches&&target===null
      if(![x,y,w,h,cols,rows].every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||
          x+w>width||y+h>height||cols<1||rows<1||cols>3440||rows>1440||
          (!delta&&(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||
          target.byteLength<4*cols*rows)))throw RangeError('Invalid projection')
      if(cols*rows>maxPixels)throw RangeError('Projection exceeds output limit')
      const cw=Math.min(w,cols),ch=Math.min(h,rows)
      if(delta)reserveHistory(cols*rows)
      const expand=delta&&sourceCells&&cw*ch===area&&inks===undefined
      if(expand){
        compose(t,ratios,hidden,sourceDirty,sourceCells)
      }else if(projected&&cw*ch<area){
        retained=false
        if(typeof hidden!=='bigint'||hidden<0n||hidden>>BigInt(clocks)||(hidden&&!ground))
          throw RangeError('Expected grounded filter and valid clock mask')
        inks=checkedInks(inks)
        if(ratios)phases.set(encode(ratios,clocks))
        try{
          if(inks)apply(inks)
          const count=ratios?phases.length:0
          const ok=ground?e.program_view(base,words,table,129,pixels,cw*ch,sample(t),
            inputs,count,x,y,w,h,cw,ch,under,area,hidden):
            e.program_project(base,words,table,129,pixels,cw*ch,sample(t),
              inputs,count,x,y,w,h,cw,ch)
          if(!ok)throw Error('Projection failed')
        }finally{if(inks)apply(palette)}
      }else{
        if(ratios)paintPhases(ratios,inks,hidden)
        else paint(t)
      }
      if(delta){
        const columns=Math.ceil(cols/8),lines=Math.ceil(rows/8),count=columns*lines
        const reset=lastWidth!==cols||lastHeight!==rows||!display?.length
        if(display?.length!==cols*rows)display=new Uint32Array(cols*rows)
        lastWidth=0
        const same=!reset&&lastCols===cw&&lastRows===ch&&e.program_repeat
        let ok
        if(expand&&(same||reset))
          ok=e.program_expand(pixels,area,cw,ch,prior,cols*rows,cols,rows,dirty,count,sourceDirty,sourceCells,+reset)
        else if(same)
          ok=e.program_repeat(pixels,cw*ch,cw,ch,prior,cols*rows,cols,rows,dirty,count)
        else
          ok=e.program_delta(pixels,cw*ch,cw,ch,prior,cols*rows,cols,rows,dirty,count,+reset)
        if(!ok)throw Error('Projected patch failed')
        const blocks=maskView.slice(0,count)
        const source=new Uint32Array(e.memory.buffer,prior,cols*rows)
        // Beyond sparse damage, one bulk copy beats per-cell JS loops.
        let changed=0
        for(let j=0;j<count;j++)changed+=blocks[j]
        if(changed*8>count)display.set(source)
        else if(changed)for(let j=0;j<count;j++){
          if(!blocks[j])continue
          const x=j%columns*8,y=Math.floor(j/columns)*8
          for(let row=y;row<Math.min(y+8,rows);row++){
            const start=row*cols+x,end=start+Math.min(8,cols-x)
            for(let k=start;k<end;k++)display[k]=source[k]
          }
        }
        lastWidth=cols
        lastHeight=rows
        lastCols=cw
        lastRows=ch
        retained=!!expand
        return {rgba:new Uint8ClampedArray(display.buffer),blocks,columns,rows:lines,width:cols,height:rows}
      }
      if(viewPatches)lastWidth=0
      if(projected)transfer(bytes,cw,{x:0,y:0,width:cw,height:ch,w:cols,h:rows},target)
      else transfer(bytes,width,view,target)
      return target
    },
    // Independent layer toggles on opaque native ink. Share the existing
    // trace block with drawing and invalidate its incremental state.
    exposureAtPhases(ratios,points,out){
      if(ground||!e.program_exposure)throw Error('Expected ungrounded exposure support')
      if(!(points instanceof Uint32Array)||points.length%3||points.length>3*traceBlock)
        throw RangeError('Expected up to 4096 x, y, layer triples')
      const count=points.length/3
      out??=new Uint8Array(count)
      if(!(out instanceof Uint8Array)||out.length<count)throw RangeError('Short exposure buffer')
      phases.set(encode(ratios,clocks))
      retained=false
      const scratch=new Uint32Array(e.memory.buffer,pixels,points.length)
      scratch.set(points)
      if(!e.program_exposure(base,words,table,129,inputs,phases.length,pixels,points.length))
        throw RangeError('Invalid exposure point')
      for(let i=0;i<count;i++)out[i]=scratch[3*i]
      return out
    },
    stackAtPhases(ratios,x,y){
      retained=false
      if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=width||y>=height)
        throw RangeError('Point outside painting')
      phases.set(encode(ratios,clocks))
      if(!e.program_stack(base,words,table,129,inputs,phases.length,x,y,mask,1))
        throw Error('Invalid stack request')
      return result[0]
    },
  })
}
export {encode as encodePhases}
