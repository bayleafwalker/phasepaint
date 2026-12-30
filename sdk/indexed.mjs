import {indexedBlocks} from './media/index.mjs'

// The table is unused until q_index. Borrow its first 64 KiB for input.
// Transposed tables and rotated references must arrive as complete blocks.
function unpack(e,bytes,blocks,data,words,table,count){
  const capacity=65536
  if(count*8<capacity)throw RangeError('Indexed staging space too small')
  const staging=new Uint8Array(e.memory.buffer,table,capacity)
  for(const {kind,n,pos,start} of blocks){
    const stride=kind===1?1:kind===2?2:4
    const prefix=kind===1?1024:0
    if(prefix)staging.set(bytes.subarray(pos,pos+prefix))
    const step=kind===6?n:(capacity-prefix)/stride
    for(let i=0;i<n;i+=step){
      const size=Math.min(step,n-i)
      const length=kind===6?8:size*stride
      const from=pos+prefix+i*stride
      staging.set(bytes.subarray(from,from+length),prefix)
      if(!e.q_chunk(table,prefix+length,data,words,start+i,kind,size,kind===5&&i!==0))
        throw RangeError('Invalid QFP2 payload')
    }
  }
  staging.fill(0)
}

// Full renderers own an arena. Compact views share immutable input and
// index tables within a scene and borrow disjoint scratch slots.
// All input and table bounds are checked before exposing a draw function.
function memoryInfo(compact,surfaceBytes,stats){
  // Retaining metadata after close must not retain the Wasm arena.
  return Object.freeze({compact,surfaceBytes,get linearBytes(){return stats.linearBytes},
    get slots(){return stats.slots}})
}

export async function openIndexed(wasm,bytes,maxPixels=3440*1440){
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors()
  const area=1720*720
  function alloc(size){
    const p=e.blood_alloc(size,16)
    if(!p)throw RangeError('Indexed allocation failed')
    return p
  }
  const packed=bytes[3]===50?indexedBlocks(bytes):null
  const words=packed?packed.length:bytes.length/4
  const data=alloc(4*words)
  const count=Number(e.q_layout()),table=alloc(8*count),bounds=alloc(32),scratch=alloc(94*8)
  if(packed)unpack(e,bytes,packed.blocks,data,words,table,count)
  else new Uint8Array(e.memory.buffer,data,bytes.length).set(bytes)
  const hz=e.q_index(data,words,table,count,bounds,4)
  if(!hz)throw RangeError('Invalid QFP1 program')
  const [maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans]=Array.from(new BigUint64Array(e.memory.buffer,bounds,4),Number)
  if(maxSourceWrites>66000000)throw RangeError('Exceeds indexed draw budget')
  const compact=maxPixels<=131072
  const capacity=compact?maxPixels:area
  const cost=Object.freeze({maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans})
  const free=[]
  const surfaceBytes=compact?12*capacity:8*area
  const stats={linearBytes:0,slots:0}
  const memory=memoryInfo(compact,surfaceBytes,stats)
  function create(){
    let start=free.pop()
    if(start===undefined){
      start=alloc(surfaceBytes+(compact?1024:0))
      if(compact)new Uint32Array(e.memory.buffer,start+1024,2*capacity).fill(0)
      else new Uint32Array(e.memory.buffer,start,area).set(new Uint32Array(e.memory.buffer,data+24,area))
      stats.linearBytes=e.memory.buffer.byteLength
      stats.slots++
    }
    const source=compact?start+1024:start,frame=source+(compact?8*capacity:4*area)
    let rgba
    return {hz,memory,cost,another:compact?create:null,
      close(){if(compact&&start!==undefined)free.push(start);start=undefined;rgba=null},
      next(t,v){
        const delta=e.q_wake(data,words,table,count,scratch,94,t,v.x,v.y,v.width,v.height)
        return delta?t+delta:null
      },
      draw(t,v){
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
      }}
  }
  return create()
}
