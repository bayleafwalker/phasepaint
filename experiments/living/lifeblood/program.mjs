// The same Blood index, event evaluator and ordered span renderer as Wayland.
// Copy the verified program into a private instance. Only RGBA escapes.
function sample(t){
  if(Number.isSafeInteger(t))t=BigInt(t)
  if(typeof t!=='bigint'||t<0n||t>0xffffffffffffffffn)throw RangeError('Expected unsigned 64-bit sample')
  return t
}

export async function openProgram(wasmBytes,decoded){
  if(!(decoded instanceof Uint8Array)||decoded.length<32||decoded.length%4||decoded.length>33554432)
    throw Error('Invalid LFB1 byte length')
  const {instance}=await WebAssembly.instantiate(wasmBytes)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const words=decoded.length/4
  const base=e.memory.grow(Math.ceil((decoded.length+1040)/65536))*65536
  const table=base+Math.ceil(decoded.length/8)*8
  new Uint8Array(e.memory.buffer,base,decoded.length).set(decoded)
  if(!e.program_index(base,words,table,129))throw Error('Invalid LFB1 program')
  const data=new Uint32Array(e.memory.buffer,base,words)
  const [,width,height,hz,clocks,,eventCount]=data
  const names=Array.from({length:eventCount},(_,i)=>{
    const at=8+3*clocks+54*i+5
    return String.fromCharCode(...data.subarray(at+1,at+1+data[at]))
  })
  const area=width*height
  const pixels=e.memory.grow(Math.ceil(area/16384))*65536
  const rgba=new Uint8ClampedArray(area*4)
  const bytes=new Uint8ClampedArray(e.memory.buffer,pixels,area*4)
  return Object.freeze({width,height,hz,
    draw(t){
      if(!e.program_draw(base,words,table,129,pixels,area,sample(t)))throw Error('Drawing failed')
      rgba.set(bytes)
      return rgba
    },
    events(t){
      const bits=e.program_events(base,words,sample(t))
      return names.filter((_,i)=>bits&(1n<<BigInt(i)))
    }
  })
}
