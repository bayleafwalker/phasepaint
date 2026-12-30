// One private Blood arena per renderer. The host supplies trusted Wasm.
// All input and table bounds are checked before exposing a draw function.
export async function openIndexed(wasm,bytes){
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors()
  const area=1720*720
  function alloc(size){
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
  }
  const count=Number(e.q_layout()),table=alloc(8*count),bounds=alloc(16)
  const hz=e.q_index(data,words,table,count,bounds,2)
  if(!hz)throw RangeError('Invalid QFP1 program')
  const [maxSpans,maxSourceWrites]=Array.from(new BigUint64Array(e.memory.buffer,bounds,2),Number)
  if(maxSourceWrites>66000000)throw RangeError('Exceeds indexed draw budget')
  const source=alloc(4*area),frame=alloc(4*area)
  new Uint32Array(e.memory.buffer,source,area).set(new Uint32Array(e.memory.buffer,data+24,area))
  const rgba=new Uint8ClampedArray(e.memory.buffer,frame,4*area)
  const tracks=new Uint32Array(e.memory.buffer,data,6)[4]
  return {hz,cost:Object.freeze({maxSpans,maxSourceWrites,
      maxWakeEdges:(tracks+1)*384,maxWakeSpans:(tracks+384)*30}),
    next(t,v){
      const delta=e.q_wake(data,words,table,count,t,v.x,v.y,v.width,v.height)
      return delta?t+delta:null
    },
    draw(t,v){
      const cols=Math.min(v.width,v.w),rows=Math.min(v.height,v.h)
      if(cols*rows<=131072){
        if(!e.q_view(data,words,table,count,source,area,frame,area,t,v.x,v.y,v.width,v.height,cols,rows))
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
