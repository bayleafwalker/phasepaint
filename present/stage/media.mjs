// The only artist-program reader is the one the other Phasepaint hosts use.
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'

async function readExact(body,size){
  const reader=body.getReader(), out=new Uint8Array(size)
  let used=0
  try{
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      if(used+value.byteLength>size){
        await reader.cancel()
        throw Error('Oversize media')
      }
      out.set(value,used)
      used+=value.byteLength
    }
  }finally{reader.releaseLock()}
  if(used!==size)throw Error('Incomplete media')
  return out
}

export async function readAsset(asset,root){
  let bytes
  if(asset.data)bytes=Uint8Array.from(atob(asset.data),c=>c.charCodeAt(0))
  else{
    const url=new URL(asset.path,root)
    const result=await fetch(url,{mode:'same-origin',redirect:'error'})
    if(!result.ok||!result.body)throw Error('Missing media')
    bytes=await readExact(result.body,asset.size)
  }
  if(bytes.length!==asset.size)throw Error('Wrong file size')
  if(globalThis.crypto?.subtle){
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    if(hash.some((b,i)=>b!==parseInt(asset.sha.slice(2*i,2*i+2),16)))
      throw Error('Wrong revision')
  }
  return bytes
}

// The publisher supplies fixed, content-addressed paths. A fragment can
// choose a work or time, never an executable or a file to retrieve.
export function library({engine,works},root){
  const painters=new Map()
  let wasm
  async function load(work){
    const {program}=work
    if(program.raw>32*1024*1024||program.size>1024*1024)throw Error('Program too large')
    wasm??=readAsset(engine,root).catch(error=>{wasm=null;throw error})
    const [life,pack]=await Promise.all([wasm,readAsset(program,root)])
    const source=new Blob([pack]).stream().pipeThrough(new DecompressionStream('gzip'))
    const player=await openProgram(life,await readExact(source,program.raw))
    if(player.width!==work.width||player.height!==work.height||
       player.hz!==work.hz||player.clockCount!==work.tracks.length)throw Error('Wrong painting')
    return player
  }
  return {
    open(id){
      const work=works.find(w=>w.id===id)
      if(!work)throw Error('Unknown work')
      if(!painters.has(id))painters.set(id,load(work).catch(error=>{painters.delete(id);throw error}))
      return painters.get(id)
    },
    has(id){return painters.has(id)}
  }
}

export function paint(canvas,player,pixels,view){
  const [x,y,w,h]=view??[0,0,player.width,player.height]
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  canvas.getContext('2d',{alpha:false}).putImageData(new ImageData(pixels,player.width,player.height),-x,-y)
}
