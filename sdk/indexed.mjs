import {transfer} from './program.mjs'
import {indexedBlocks,indexedBlockLength,WrongExtent} from './media/index.mjs'

// The table is unused until q_index. Borrow its first 64 KiB for input.
// Transposed tables and rotated references must arrive as complete blocks.
async function unpack(e,bytes,blocks,data,words,table,count,consume){
  const capacity=65536
  if(count*8<capacity)throw RangeError('Indexed staging space too small')
  const staging=new Uint8Array(e.memory.buffer,table,capacity)
  async function block({kind,n,pos,start}){
    if(start+n>words)throw new WrongExtent()
    const stride=kind===1?1:kind===2?2:4
    const prefix=kind===1?1024:0
    if(prefix){
      if(consume)await consume(staging.subarray(0,prefix))
      else staging.set(bytes.subarray(pos,pos+prefix))
    }
    const step=kind===6?n:(capacity-prefix)/stride
    for(let i=0;i<n;i+=step){
      const size=Math.min(step,n-i)
      const length=kind===6?8:size*stride
      const from=pos+prefix+i*stride
      if(consume)await consume(staging.subarray(prefix,prefix+length))
      else staging.set(bytes.subarray(from,from+length),prefix)
      if(!e.q_chunk(table,prefix+length,data,words,start+i,kind,size,kind===5&&i!==0))
        throw RangeError('Invalid QFP2 payload')
    }
  }
  if(!blocks){
    const actual=await directory(consume,32*1024*1024,block)
    if(actual.length!==words)throw new WrongExtent()
  }else{
    if(consume)await consume(null,8)
    for(const entry of blocks){
      if(consume)await consume(null,8)
      await block(entry)
    }
  }
  staging.fill(0)
}

// The compressed snapshot is private and fixed. Discover block extents
// without retaining the inflated input. Blood checks references and
// delta arithmetic when replaying the same stream into the final arena.
async function directory(consume,max,visit){
  const header=new Uint8Array(8),v=new DataView(header.buffer)
  await consume(header.subarray(0,4))
  const count=v.getUint32(0,true)
  if(!count||count>2048)throw RangeError('Invalid QFP2 block count')
  const blocks=[]
  let length=0
  for(let i=0;i<count;i++){
    await consume(header)
    const kind=v.getUint32(0,true),n=v.getUint32(4,true)
    const size=indexedBlockLength(kind,n,length,max)
    const entry={kind,n,start:length}
    if(visit)await visit(entry)
    else{
      await consume(null,size)
      blocks.push(entry)
    }
    length+=n
  }
  return {blocks,length}
}

export async function openIndexedStream(wasm,{format,prefix,size,max,consume,replay,hint},maxPixels,dynamic=false){
  const packed=format==='QFP2'?(hint?{length:hint}:await directory(consume,max)):null
  const words=packed?packed.length:size/4
  if(!Number.isInteger(words)||words<6+1720*720||words>8388608)
    throw RangeError('Invalid indexed length')
  const build=(reader,pause)=>makeView(wasm,maxPixels,words,packed,null,reader,dynamic,pause)
  const reopen=(_,checkpoint,snapshot,pause)=>replay(async reader=>{
    if(packed&&!packed.blocks)await reader(null,4)
    return build(reader,pause)
  },checkpoint,pause)
  function ready(first){
    const descriptor={format,profile:'indexed',width:1720,height:720,hz:first.hz,
      clockCount:0,tracks:first.tracks,renderer:null}
    return {first,reopen,descriptor}
  }
  if(packed&&!packed.blocks)return ready(await build(consume))
  if(packed)return {finish:async()=>ready(await reopen())}
  return ready(await build(async dst=>{
    dst.set(prefix)
    await consume(dst.subarray(4))
  }))
}

// Full renderers own an arena. Compact views share immutable input and
// index tables within a scene and borrow disjoint scratch slots.
// All input and table bounds are checked before exposing a draw function.
function memoryInfo(compact,surfaceBytes,stats,programBytes,inflatePasses){
  // Retaining metadata after close must not retain the Wasm arena.
  return Object.freeze({compact,surfaceBytes,programBytes,inflatePasses,get linearBytes(){return stats.linearBytes},
    get maxLinearBytes(){return stats.maxLinearBytes},get slots(){return stats.slots}})
}

export async function openIndexed(wasm,bytes,maxPixels=3440*1440,dynamic=false,pause){
  const packed=bytes[3]===50?indexedBlocks(bytes):null
  return makeView(wasm,maxPixels,packed?packed.length:bytes.length/4,packed,bytes,null,dynamic,pause)
}

async function makeView(wasm,maxPixels,words,packed,bytes,consume,dynamic,pause){
  const {module,instance}=await WebAssembly.instantiate(wasm)
  let e=instance.exports
  e.__wasm_call_ctors()
  const area=1720*720
  function alloc(size,target=e){
    const p=target.blood_alloc(size,16)
    if(!p)throw Object.assign(RangeError('Indexed allocation failed'),{code:'PP_WORK_LIMIT'})
    return p
  }
  const count=Number(e.q_layout())
  function layout(target){
    return [4*words,8*count,32,94*8].map(size=>alloc(size,target))
  }
  const [data,table,bounds,scratch]=layout(e)
  if(packed)await unpack(e,bytes,packed.blocks,data,words,table,count,consume)
  else {
    const dst=new Uint8Array(e.memory.buffer,data,4*words)
    if(consume)await consume(dst)
    else dst.set(bytes)
  }
  if(pause)await pause()
  const hz=e.q_index(data,words,table,count,bounds,4)
  if(!hz)throw RangeError('Invalid QFP1 program')
  if(pause)await pause()
  const [maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans]=Array.from(new BigUint64Array(e.memory.buffer,bounds,4),Number)
  if(maxSourceWrites>66000000)throw RangeError('Exceeds indexed draw budget')
  const tracks=new DataView(e.memory.buffer).getUint32(data+16,true)
  const compact=maxPixels<=131072
  // Only private CPU instances can own the memory tail. Shared slots,
  // scanout and older modules retain their fixed allocation policy.
  const growable=dynamic&&!compact&&!!e.q_lazy&&!!e.q_compact
  const capacity=compact?maxPixels:area
  const cost=Object.freeze({maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans})
  const free=[],probes=[]
  const surfaceBytes=compact?12*capacity:8*area
  const stats={linearBytes:0,slots:0}
  const memory=memoryInfo(compact,surfaceBytes,stats,4*words,consume?(packed?.blocks?2:1):0)
  function create(){
    // Finish all allocator calls before taking ownership of the tail.
    // The density probe must survive changes of scratch representation.
    let probe=growable&&e.q_dense?alloc(1024):undefined
    let start=free.pop()
    if(start===undefined){
      start=growable?e.memory.buffer.byteLength:alloc(surfaceBytes+(compact?1024:0))
      if(compact)new Uint32Array(e.memory.buffer,start+1024,2*capacity).fill(0)
      else if(!e.q_lazy)new Uint32Array(e.memory.buffer,start,area).set(new Uint32Array(e.memory.buffer,data+24,area))
      stats.linearBytes=e.memory.buffer.byteLength
      // The adaptive tail can use key pairs on small grids or two dense planes.
      const tail=Math.max(1024+12*Math.min(area,131072),8*area)
      stats.maxLinearBytes=stats.linearBytes+(growable?65536*Math.ceil(tail/65536):0)
      stats.slots++
    }
    let small=compact||growable,limit=growable?0:capacity
    let source=small?start+1024:start,frame=source+(small?8*limit:4*area)
    let rgba
    function reserve(grid){
      if(!Number.isSafeInteger(grid)||grid<1||grid>area)throw RangeError('Invalid indexed grid')
      if(grid<=limit)return
      const nextSmall=grid<=131072
      const bytes=nextSmall?1024+12*grid:4*(area+grid)
      const pages=Math.ceil((start+bytes-e.memory.buffer.byteLength)/65536)
      if(pages>0){
        try{e.memory.grow(pages)}
        catch(error){
          if(error instanceof RangeError)error.code='PP_WORK_LIMIT'
          throw error
        }
      }
      stats.linearBytes=e.memory.buffer.byteLength
      // The old output overlaps newly added key pairs. Clear only those
      // pairs or a colour could be mistaken for a cached source address.
      if(nextSmall)new Uint32Array(e.memory.buffer,source+8*limit,2*(grid-limit)).fill(0)
      small=nextSmall
      limit=grid
      source=small?start+1024:start
      frame=source+(small?8*limit:4*area)
      rgba=undefined
    }
    // Wasm pages cannot shrink. Rebuild only the validated index, leaving
    // the old arena and presentation history live until replacement succeeds.
    function trim(maxExtraBytes){
      if(!Number.isSafeInteger(maxExtraBytes)||maxExtraBytes<0)throw RangeError('Invalid trim budget')
      if(!limit||start>maxExtraBytes)return 0
      const fresh=new WebAssembly.Instance(module).exports
      fresh.__wasm_call_ctors()
      const offsets=layout(fresh)
      if(offsets.some((v,i)=>v!==[data,table,bounds,scratch][i]))
        throw Error('Incompatible indexed allocation layout')
      new Uint8Array(fresh.memory.buffer,data,words*4).set(new Uint8Array(e.memory.buffer,data,words*4))
      if(fresh.q_index(data,words,table,count,bounds,4)!==hz)
        throw Error('Indexed rebuild failed')
      const nextProbe=fresh.q_dense?alloc(1024,fresh):undefined
      if(nextProbe!==probe||fresh.memory.buffer.byteLength!==start)
        throw Error('Incompatible indexed scratch layout')
      const released=stats.linearBytes-start
      e=fresh
      stats.linearBytes=start
      limit=0
      small=true
      source=frame=start+1024
      rgba=undefined
      invalidate()
      return released
    }
    function next(t,v){
      const delta=e.q_wake(data,words,table,count,scratch,94,t,v.x,v.y,v.width,v.height)
      return delta?t+delta:null
    }

    // One resident program per scene. Atlas upload and CPU composition
    // are synchronous. Reuse the two full surfaces for either operation.
    function display(scanout){
      if(compact||growable)throw Error('Display requires full indexed scratch')
      const plane=ptr=>new Uint32Array(e.memory.buffer,ptr,area)
      const sprites=new DataView(e.memory.buffer).getUint32(data+20,true)
      let eligible=!sprites&&!!e.q_atlas,atlas=false,lookup
      function cpu(t,v){
        atlas=false
        return draw(t,v)
      }
      return canvas=>{
        if(!canvas)throw Error('A dedicated canvas is required')
        if(eligible&&!atlas){
          const groups=e.q_atlas(data,words,table,count,source,area,frame,area)
          atlas=true
          eligible=groups>=0
          if(eligible&&!lookup){
            const length=Math.ceil((4096*tracks+groups+1)/1024)*1024
            const ptr=alloc(4*length)
            lookup=new Uint32Array(e.memory.buffer,ptr,length)
            stats.linearBytes=e.memory.buffer.byteLength
          }
        }
        const gl=eligible&&canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
        if(!gl)return {next,draw:cpu}
        const submit=scanout(gl,plane(data+24),plane(source),plane(frame),lookup,4096*tracks)
        return {gl,next,draw(t,v){
          if(gl.isContextLost())throw Error('Graphics context lost')
          e.inks(data,words,table,count,lookup.byteOffset,lookup.length,t)
          submit(v)
        },close(){gl.getExtension('WEBGL_lose_context')?.loseContext()}}
      }
    }
    function reserveView(v,project){
      const grid=Math.min(v.width,v.w)*Math.min(v.height,v.h)
      reserve(project||grid<=131072?grid:area)
    }
    function draw(t,v,project=false){
      const cols=Math.min(v.width,v.w),rows=Math.min(v.height,v.h)
      const direct=project||cols*rows<=131072
      if(growable)reserveView(v,project)
      // Another view's allocation can detach the old linear memory buffer.
      if(rgba?.buffer!==e.memory.buffer)
        rgba=new Uint8ClampedArray(e.memory.buffer,frame,4*limit)
      if(direct){
        if(small){
          if(!e.q_compact(data,words,table,count,start,128,source,2*limit,frame,limit,
              t,v.x,v.y,v.width,v.height,cols,rows))throw Error('Compact indexed view failed')
        }else if(!e.q_view(data,words,table,count,source,area,frame,limit,t,v.x,v.y,v.width,v.height,cols,rows))
          throw Error('Indexed view failed')
        v.x=v.y=0
        v.pitch=v.width=cols
        v.height=rows
        return rgba
      }
      v.pitch=1720
      if(!e.q_draw(data,words,table,count,source,area,frame,area,t))throw Error('Indexed draw failed')
      return rgba
    }
    // Expand the sampled rows into the caller's destination using global
    // output centres. No complete source or intermediate grid is needed.
    function strips(t,v,dst,blocks){
      const {x,y,width,height,w,h}=v
      const cols=Math.min(width,w),rows=Math.min(height,h)
      const lines=Math.floor(limit/cols)
      if(!lines||Math.ceil(rows/lines)>64)throw RangeError('Invalid strip length')
      const src=new Uint32Array(e.memory.buffer,frame,limit)
      const bytes=new Uint8Array(src.buffer,src.byteOffset,src.byteLength)
      const out=blocks&&new DataView(dst.buffer,dst.byteOffset,dst.byteLength)
      let row=0
      for(let j=0;j<rows;j+=lines){
        const n=Math.min(lines,rows-j)
        if(!e.q_strip(data,words,table,count,start,128,source,2*limit,frame,limit,
            t,x,y,width,height,cols,rows,j,n))throw Error('Indexed strip failed')
        if(!blocks&&w===cols&&h===rows){
          dst.set(bytes.subarray(0,n*cols*4),4*j*cols)
          continue
        }
        let previous=-1
        for(;row<h;row++){
          const local=Math.floor((2*row+1)*rows/(2*h))-j
          if(local>=n)break
          // Expand a sampled row once, even when it fills many display rows.
          if(!blocks){
            const at=4*row*w
            if(local===previous)dst.copyWithin(at,at-4*w,at)
            else transfer(bytes,cols,{x:0,y:local,width:cols,height:1,w,h:1},dst.subarray(at,at+4*w))
            previous=local
            continue
          }
          for(let i=0;i<w;i++){
            const ink=src[local*cols+Math.floor((2*i+1)*cols/(2*w))]
            const offset=4*(row*w+i)
            if(out.getUint32(offset,true)!==ink)
              blocks[(row>>3)*Math.ceil(w/8)+(i>>3)]=1
            out.setUint32(offset,ink,true)
          }
        }
      }
    }
    let history,camera
    function invalidate(){history=camera=undefined}
    function patch(t,v,adaptive=false){
      if(v.strips>1){
        const {w:width,h:height}=v,columns=Math.ceil(width/8),rows=Math.ceil(height/8)
        const reset=history?.width!==width||history.height!==height||!history.rgba.byteLength
        const rgba=reset?new Uint8ClampedArray(width*height*4):history.rgba
        const blocks=adaptive?null:new Uint32Array(columns*rows)
        if(reset)blocks?.fill(1)
        strips(t,v,rgba,reset?null:blocks)
        camera=undefined
        history={width,height,columns,rows,rgba,blocks}
        return history
      }
      const next=adaptive?{x:v.x,y:v.y,width:v.width,height:v.height}:undefined
      if(adaptive&&e.q_dense&&probe===undefined){
        probe=probes.pop()??alloc(1024)
        stats.linearBytes=e.memory.buffer.byteLength
      }
      const src=draw(t,v,true)
      let dense=false
      if(adaptive&&e.q_dense){
        const moved=camera&&(camera.x!==next.x||camera.y!==next.y||
          camera.width!==next.width||camera.height!==next.height)
        dense=!!e.q_dense(frame,v.width*v.height,v.width,v.height,probe,256,moved?1:0)
      }
      // A regular patch can leave the probe stale. Seed it again without
      // trusting the estimate until two consecutive adaptive submissions.
      const direct=adaptive&&(!camera||dense||!history?.rgba.byteLength||history.width!==v.w||history.height!==v.h||history.gw!==v.width||history?.gh!==v.height)
      history=expandChanged(src,v,history,direct)
      camera=next
      return history
    }
    return {hz,tracks,memory,cost,next,display,draw,patch,invalidate,strips:compact&&e.q_strip?strips:undefined,reserveView:growable?reserveView:undefined,trim:growable?trim:undefined,another:compact?create:null,
      get scratchBytes(){return growable?stats.linearBytes-start:0},
      close(){
        if(compact&&start!==undefined)free.push(start)
        if(!growable&&probe!==undefined)probes.push(probe)
        start=probe=undefined;rgba=null;invalidate()
      }
    }
  }
  return create()
}

// Keep the expanded pixels in host memory. One representative per
// footprint suffices only when both the grid and destination shapes match.
function expandChanged(src,{width:gw,height:gh,w,h},prior,direct){
  const reset=!prior||prior.width!==w||prior.height!==h||!prior.rgba.byteLength
  const columns=Math.ceil(w/8),rows=Math.ceil(h/8)
  const rgba=reset?new Uint8ClampedArray(4*w*h):prior.rgba
  if(direct){
    transfer(src,gw,{x:0,y:0,width:gw,height:gh,w,h},rgba)
    return {rgba,blocks:null,width:w,height:h,columns,rows,gw,gh}
  }
  const blocks=new Uint32Array(columns*rows)
  const input=new Uint32Array(src.buffer,src.byteOffset,gw*gh)
  const output=new Uint32Array(rgba.buffer)
  if(reset){
    transfer(src,gw,{x:0,y:0,width:gw,height:gh,w,h},rgba)
    blocks.fill(1)
  }else if(prior.gw===gw&&prior.gh===gh&&4*gw*gh<=w*h){
    // Above this fill budget, keep computing exact masks against the old
    // footprints and finish with one contiguous expansion.
    const budget=Math.floor(gw*gh/16)
    let changed=0
    for(let j=0;j<gh;j++){
      const top=Math.floor((2*j*h+gh-1)/(2*gh))
      const bottom=Math.floor((2*(j+1)*h+gh-1)/(2*gh))
      for(let i=0,left=0;i<gw;i++){
        const right=Math.floor((2*(i+1)*w+gw-1)/(2*gw))
        const ink=input[j*gw+i]
        if(output[top*w+left]!==ink){
          if(++changed<=budget)for(let y=top;y<bottom;y++)output.fill(ink,y*w+left,y*w+right)
          for(let y=top>>3;y<=((bottom-1)>>3);y++)
            blocks.fill(1,y*columns+(left>>3),y*columns+((right+7)>>3))
        }
        left=right
      }
    }
    if(changed>budget)transfer(src,gw,{x:0,y:0,width:gw,height:gh,w,h},rgba)
  }else{
    for(let y=0;y<h;y++){
      const row=Math.floor((2*y+1)*gh/(2*h))*gw
      for(let x=0;x<w;x++){
        const ink=input[row+(w===gw?x:Math.floor((2*x+1)*gw/(2*w)))]
        if(output[y*w+x]!==ink){
          output[y*w+x]=ink
          blocks[(y>>3)*columns+(x>>3)]=1
        }
      }
    }
  }
  return {rgba,blocks,width:w,height:h,columns,rows,gw,gh}
}
