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

export async function openIndexedStream(wasm,{format,prefix,size,max,consume,replay,hint},maxPixels){
  const packed=format==='QFP2'?(hint?{length:hint}:await directory(consume,max)):null
  const words=packed?packed.length:size/4
  if(!Number.isInteger(words)||words<6+1720*720||words>8388608)
    throw RangeError('Invalid indexed length')
  const build=reader=>makeView(wasm,maxPixels,words,packed,null,reader)
  const reopen=()=>replay(async reader=>{
    if(packed&&!packed.blocks)await reader(null,4)
    return build(reader)
  })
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
    get slots(){return stats.slots}})
}

export async function openIndexed(wasm,bytes,maxPixels=3440*1440){
  const packed=bytes[3]===50?indexedBlocks(bytes):null
  return makeView(wasm,maxPixels,packed?packed.length:bytes.length/4,packed,bytes,null)
}

async function makeView(wasm,maxPixels,words,packed,bytes,consume){
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors()
  const area=1720*720
  function alloc(size){
    const p=e.blood_alloc(size,16)
    if(!p)throw RangeError('Indexed allocation failed')
    return p
  }
  const data=alloc(4*words)
  const count=Number(e.q_layout()),table=alloc(8*count),bounds=alloc(32),scratch=alloc(94*8)
  if(packed)await unpack(e,bytes,packed.blocks,data,words,table,count,consume)
  else {
    const dst=new Uint8Array(e.memory.buffer,data,4*words)
    if(consume)await consume(dst)
    else dst.set(bytes)
  }
  const hz=e.q_index(data,words,table,count,bounds,4)
  if(!hz)throw RangeError('Invalid QFP1 program')
  const [maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans]=Array.from(new BigUint64Array(e.memory.buffer,bounds,4),Number)
  if(maxSourceWrites>66000000)throw RangeError('Exceeds indexed draw budget')
  const tracks=new DataView(e.memory.buffer).getUint32(data+16,true)
  const compact=maxPixels<=131072
  const capacity=compact?maxPixels:area
  const cost=Object.freeze({maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans})
  const free=[]
  const surfaceBytes=compact?12*capacity:8*area
  const stats={linearBytes:0,slots:0}
  const memory=memoryInfo(compact,surfaceBytes,stats,4*words,consume?(packed?.blocks?2:1):0)
  function create(){
    let start=free.pop()
    if(start===undefined){
      start=alloc(surfaceBytes+(compact?1024:0))
      if(compact)new Uint32Array(e.memory.buffer,start+1024,2*capacity).fill(0)
      else if(!e.q_lazy)new Uint32Array(e.memory.buffer,start,area).set(new Uint32Array(e.memory.buffer,data+24,area))
      stats.linearBytes=e.memory.buffer.byteLength
      stats.slots++
    }
    const source=compact?start+1024:start,frame=source+(compact?8*capacity:4*area)
    let rgba
    function next(t,v){
      const delta=e.q_wake(data,words,table,count,scratch,94,t,v.x,v.y,v.width,v.height)
      return delta?t+delta:null
    }

    // One resident program per scene. Atlas upload and CPU composition
    // are synchronous. Reuse the two full surfaces for either operation.
    function display(scanout){
      if(compact)throw Error('Display requires full indexed scratch')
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
    function draw(t,v){
      // Another view's allocation can detach the old linear memory buffer.
      if(rgba?.buffer!==e.memory.buffer)
        rgba=new Uint8ClampedArray(e.memory.buffer,frame,4*capacity)
      const cols=Math.min(v.width,v.w),rows=Math.min(v.height,v.h)
      if(cols*rows<=131072){
        if(compact){
          if(!e.q_compact(data,words,table,count,start,128,source,2*capacity,frame,capacity,
              t,v.x,v.y,v.width,v.height,cols,rows))throw Error('Compact indexed view failed')
        }else if(!e.q_view(data,words,table,count,source,area,frame,area,t,v.x,v.y,v.width,v.height,cols,rows))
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
    return {hz,tracks,memory,cost,next,display,draw,another:compact?create:null,
      close(){if(compact&&start!==undefined)free.push(start);start=undefined;rgba=null}
    }
  }
  return create()
}
