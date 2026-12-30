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
  // After QFP2 expansion nothing reads the input slice again. Reuse its
  // aligned storage before growing linear memory for indexes or views.
  let spare=0,end=0
  function alloc(size){
    if(spare && spare+size<=end){
      const p=spare
      spare+=Math.ceil(size/16)*16
      new Uint8Array(e.memory.buffer,p,size).fill(0)
      return p
    }
    const p=e.blood_alloc(size,16)
    if(!p)throw RangeError('Indexed allocation failed')
    return p
  }
  const input=alloc(bytes.length)
  new Uint8Array(e.memory.buffer,input,bytes.length).set(bytes)
  let data=input,words=bytes.length/4
  if(bytes[3]===50){
    words=Number(e.q_unpack(input,bytes.length,0,0))
    if(!words)throw RangeError('Invalid QFP2 layout')
    data=alloc(4*words)
    if(e.q_unpack(input,bytes.length,data,words)!==BigInt(words))throw RangeError('Invalid QFP2 payload')
    spare=input
    end=input+bytes.length
  }
  const count=Number(e.q_layout()),table=alloc(8*count),bounds=alloc(16)
  const hz=e.q_index(data,words,table,count,bounds,2)
  if(!hz)throw RangeError('Invalid QFP1 program')
  const [maxSpans,maxSourceWrites]=Array.from(new BigUint64Array(e.memory.buffer,bounds,2),Number)
  if(maxSourceWrites>66000000)throw RangeError('Exceeds indexed draw budget')
  const compact=maxPixels<=131072
  const capacity=compact?maxPixels:area
  const tracks=new Uint32Array(e.memory.buffer,data,6)[4]
  const cost=Object.freeze({maxSpans,maxSourceWrites,
    maxWakeEdges:(tracks+1)*384,maxWakeSpans:(tracks+384)*30})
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
        const delta=e.q_wake(data,words,table,count,t,v.x,v.y,v.width,v.height)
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
