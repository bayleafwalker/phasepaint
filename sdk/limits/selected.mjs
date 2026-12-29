// Fixed scratch per renderer. The host can copy just the selected run pairs
// or keep a slot per ink and reuse a pose until its identity changes.
export async function selected(life,tracks,background,cache,ground){
  const {instance}=await WebAssembly.instantiate(life)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  if(!e.program_ink)throw Error('Missing Blood program_ink')
  const {width,height}=tracks[0].info
  const area=width*height
  let size=0
  const offsets=tracks.map(t=>{
    const start=cache?size:0
    size=Math.max(size,start+t.maxRuns)
    return start
  })
  const pixels=e.memory.grow(Math.ceil((area*4+size)/65536))*65536
  const scratch=pixels+area*4
  const rgba=new Uint8ClampedArray(e.memory.buffer,pixels,area*4)
  const buffers=tracks.map((t,i)=>new Uint8Array(e.memory.buffer,scratch+offsets[i],t.maxRuns))
  const indices=new Int32Array(tracks.length).fill(-1)
  const lengths=new Uint32Array(tracks.length)
  const borrowed=new Uint8ClampedArray(area*4)
  return {
    scratchBytes:size,
    draw(slots,target,stats){
      if(target!==undefined&&(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||
        target.buffer===borrowed.buffer||target.byteLength<area*4))throw RangeError('Expected caller-owned RGBA8 output')
      if(ground)rgba.set(ground)
      for(let i=0;i<tracks.length;i++){
        const key=slots[i].index
        if(!cache||indices[i]!==key){
          lengths[i]=tracks[i].copyPose(key,buffers[i])
          indices[i]=key
          stats.copiedBytes+=lengths[i]
        }else stats.hits++
        if(!e.program_ink(pixels,area,width,(i||ground)?0:background,tracks[i].ink,scratch+offsets[i],lengths[i]/4))
          throw Error('Invalid selected layer')
      }
      const dst=target??borrowed
      dst.set(rgba)
      return dst
    },
    close(){}
  }
}
