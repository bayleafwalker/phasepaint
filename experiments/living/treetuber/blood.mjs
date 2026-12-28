// The public Phasepaint kernel cycles the fireflies' 16-colour ramp.
// Only transfer the small patch, never the full painting.
export async function blood(){
  try{
    const response=await fetch(new URL('../../../blood.wasm',import.meta.url))
    if(!response.ok)return
    const {instance}=await WebAssembly.instantiate(await response.arrayBuffer())
    const {memory,cycle,__wasm_call_ctors}=instance.exports
    __wasm_call_ctors?.()
    const base=memory.grow(1)*65536
    const words=new Uint32Array(memory.buffer,base,128)
    function run(pixels,offsets,keys,ramp,step){
      const n=offsets.length
      if(n>36||keys.length!==n||ramp.length!==16)throw RangeError('Bad firefly patch')
      for(let i=0;i<n;i++)words[36+i]=i
      words.set(keys,72)
      words.set(ramp,108)
      cycle(base,n,base+144,n,base+288,n,base+432,16,step)
      for(let i=0;i<n;i++)pixels[offsets[i]]=words[i]
    }
    const test=[0]
    run(test,[0],[15],[73,...Array(15).fill(0)],1)
    if(test[0]===73)return run
  }catch{ /* The same palette lookup is implemented in paint.mjs. */ }
}
