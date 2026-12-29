// Allocate once per scene, beyond the module's initial memory. Neither
// cycle implementation allocates or calls the host. Grow before making views.
async function kernel(preference,assets={blood:'blood.wasm',rust:'rust.wasm'}) {
  const names = preference==='js'?[]:preference==='rust'?['rust']:['blood','rust']
  for(const name of names) {
    try {
      if(!assets[name])continue
      const source=assets[name]
      const response=typeof source==='string'?await fetch(source):new Response(source)
      if(!response.ok) throw Error(response.status)
      const module=await WebAssembly.compile(await response.arrayBuffer())
      const api=new WebAssembly.Instance(module).exports
      api.__wasm_call_ctors?.()
      const {memory,cycle}=api
      const base=memory.grow(1)*65536
      const probe=new Uint32Array(memory.buffer,base,19)
      probe.set([0,0,15,73])
      cycle(base,1,base+4,1,base+8,1,base+12,16,1)
      if(probe[0]!==73) throw Error('Palette wrap failed')
      return {name,memory,cycle,base}
    } catch(error) {
      console.warn(name+' unavailable',error)
    }
  }
  return {name:'js'}
}

function bind(engine, patches) {
  if(!engine.memory)return
  const {memory,cycle,base}=engine
  const size=patches.reduce((sum,p)=>sum+p.buffers.reduce((n,a)=>n+a.byteLength,0),0)
  if(memory.buffer.byteLength<base+size)
    memory.grow(Math.ceil((base+size-memory.buffer.byteLength)/65536))
  let address=base
  for(const patch of patches){
    const args=[]
    for(const buffer of patch.buffers){
      new Uint32Array(memory.buffer,address,buffer.length).set(buffer)
      args.push(address,buffer.length)
      address+=buffer.byteLength
    }
    const rgba=new Uint8ClampedArray(memory.buffer,args[0],args[1]*4)
    patch.image=new ImageData(rgba,patch.image.width)
    patch.run=step=>cycle(...args,step&15)
    patch.buffers[3]=new Uint32Array(memory.buffer,args[6],args[7])
  }
}
// Validate the contract before passing disjoint buffers to either backend.
function validate(patches) {
  const prior=[]
  for(const p of patches){
    const {x,y,image:{width:w,height:h},buffers:[pixels,offsets,keys,ramp]}=p
    if(![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<=0 || h<=0 ||
       x+w>1720 || y+h>720 || pixels.length!==w*h ||
       prior.some(q=>x<q.right && q.x<x+w && y<q.bottom && q.y<y+h))
      throw Error('Patch bounds or overlap')
    prior.push({x,y,right:x+w,bottom:y+h})
    if(!keys.length || keys.length!==offsets.length || ramp.length%16 || ramp.length>4096)
      throw Error('Invalid palette shape')
    for(let i=0;i<keys.length;i++){
      if(offsets[i]>=pixels.length || (i && offsets[i]<=offsets[i-1]) || keys[i]>=ramp.length)
        throw Error('Invalid palette path')
    }
  }
}
