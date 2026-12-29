import {identity} from './direction.mjs'
import {openProgram} from './lifeblood/program.mjs'

// A positional program may have the right dimensions and a different clock
// order. Bind each shipped program to the exact editable scene revision.
const files={
  'glasswater':'crossing/glasswater.qfp.gz',
  'reed-light':'lifeblood/programs/reed-light.qfp.gz',
  'north-mole':'lifeblood/programs/north-mole.qfp.gz',
  'last-ferry':'ferry/last-ferry.qfp.gz'
}

export async function binding(scene,bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return [await identity(scene),[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')]
}
export function locationFor(id){
  if(!Object.hasOwn(files,id))throw Error('Unknown program')
  return files[id]
}
async function bounded(stream,limit){
  const reader=stream.getReader(),chunks=[]
  let total=0
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    total+=value.length
    if(total>limit){await reader.cancel();throw RangeError('Oversized built-in program')}
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}
export async function loadProgram(scene,wasmBytes,registry){
  const response=await fetch(locationFor(scene.id))
  if(!response.ok)throw Error('No built-in program')
  const bytes=await bounded(response.body,1024*1024)
  const [source,pack]=await binding(scene,bytes)
  const expected=registry[scene.id]
  if(source!==expected?.[0]||pack!==expected?.[1])throw Error('Stale compiled painting')
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const program=await openProgram(wasmBytes,await bounded(stream,32*1024*1024))
  if(program.width!==scene.width||program.height!==scene.height||program.clockCount!==scene.clocks.length)
    throw Error('Invalid compiled profile')
  return program
}
