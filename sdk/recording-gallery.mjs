// One shared elapsed interval, independent recording origins. The host
// supplies the assets. A TG01 contains no URLs or executable extensions.
import {crc} from './media/index.mjs'
import {playback} from './playback.mjs'
import {saveTakeMark} from './take.mjs'

const max=2n**64n-1n
const validKey=s=>typeof s==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(s)
const equal=(a,b)=>a.every((x,i)=>x===b[i])
const check=ok=>{if(!ok)throw RangeError('Invalid recording gallery')}
const digest=async data=>new Uint8Array(await crypto.subtle.digest('SHA-256',data))
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
const add=(a,b)=>a>max-b?max:a+b
function decode(input){
  check(input instanceof Uint8Array&&input.length>=156&&input.length<=18444)
  const b=new Uint8Array(input),v=view(b),count=v.getUint32(4,true)
  check(v.getUint32(0,true)===0x31304754&&count<=128&&b.length===12+144*count&&
    v.getUint32(b.length-4,true)===crc(b.subarray(0,-4)))
  const rows=new Map()
  let previous=''
  for(let i=8;i<b.length-4;i+=144){
    const key=String.fromCharCode(...b.subarray(i,i+64)).replace(/\0+$/,'')
    const mark=b.subarray(i+96,i+144)
    check(validKey(key)&&key>previous&&v.getUint32(i+96,true)===0x31304d54&&
      v.getUint32(i+140,true)===crc(mark.subarray(0,44)))
    previous=key
    rows.set(key,{painting:b.subarray(i+64,i+96),mark,timeUs:v.getBigUint64(i+100,true)})
  }
  return rows
}
function encode(rows,elapsed=0n){
  const b=new Uint8Array(12+144*rows.size),v=view(b)
  v.setUint32(0,0x31304754,true)
  v.setUint32(4,rows.size,true)
  let i=8
  for(const key of [...rows.keys()].sort()){
    const {painting,mark,timeUs}=rows.get(key)
    b.set(new TextEncoder().encode(key),i)
    b.set(painting,i+64)
    b.set(mark,i+96)
    v.setBigUint64(i+100,add(timeUs,elapsed),true)
    v.setUint32(i+140,crc(b.subarray(i+96,i+140)),true)
    i+=144
  }
  v.setUint32(i,crc(b.subarray(0,i)),true)
  return b
}

// Bind all supplied bytes before opening any canvases. Snapshot inputs
// synchronously so a caller cannot change later members during hashing.
async function bind(entries,{position,allowMissing=false,blobs=false,maxBytes=64*1024*1024,signal}){
  check(Array.isArray(entries)&&entries.length>=1&&entries.length<=128&&
    Number.isSafeInteger(maxBytes)&&maxBytes>0&&typeof allowMissing==='boolean'&&typeof blobs==='boolean')
  const rows=position===undefined?new Map():decode(position)
  const seen=new Set(), snapshots=new Map()
  const members=entries.map(({key,source,take,timeUs,canvas,options})=>{
    const size=source instanceof Blob?source.size:source instanceof Uint8Array?source.length:0
    check(validKey(key)&&!seen.has(key)&&size>0&&
      size<=36*1024*1024&&take instanceof Uint8Array&&take.length>=80&&take.length<=8*1024*1024)
    seen.add(key)
    maxBytes-=size+take.length
    if(maxBytes<0)throw RangeError('Gallery asset budget exceeded')
    if(position!==undefined){
      check(timeUs===undefined&&rows.has(key))
      timeUs=rows.get(key).timeUs
    }
    if(blobs||source instanceof Blob){
      if(!snapshots.has(source))snapshots.set(source,source instanceof Blob?source.slice():new Blob([source]))
      source=snapshots.get(source)
    }else source=new Uint8Array(source)
    return {key,source,take:new Uint8Array(take),timeUs:timeUs??0n,canvas,options}
  })
  const missing=[...rows.keys()].filter(k=>!seen.has(k))
  if(missing.length&&!allowMissing)throw Error('Missing recording '+missing[0])
  snapshots.clear()
  const originals=new Map(), hashes=new Map()
  for(const member of members){
    signal?.throwIfAborted()
    const {key,source,take,timeUs}=member
    let painting=hashes.get(source)
    if(!painting||!blobs){
      const bytes=source instanceof Blob?new Uint8Array(await source.arrayBuffer()):source
      painting=await digest(bytes)
      if(blobs){
        const id=String.fromCharCode(...painting)
        const prior=originals.get(id)
        if(prior){
          check(prior.size===bytes.length&&equal(bytes,new Uint8Array(await prior.arrayBuffer())))
          member.source=prior
        }else originals.set(id,source)
        hashes.set(source,painting)
      }else member.source=bytes
    }else member.source=originals.get(String.fromCharCode(...painting))
    const mark=await saveTakeMark(take,timeUs)
    const old=rows.get(key)
    if(old&&(!equal(old.painting,painting)||!equal(old.mark,mark)))
      throw Error('Gallery member changed '+key)
    rows.set(key,{painting,mark,timeUs:BigInt(timeUs)})
  }
  signal?.throwIfAborted()
  return {rows,members,missing}
}

export function advanceGalleryMark(input,elapsedUs){
  check((typeof elapsedUs==='bigint'||Number.isSafeInteger(elapsedUs))&&elapsedUs>=0&&elapsedUs<=max)
  return encode(decode(input),BigInt(elapsedUs))
}

// Copy and bind a complete archive before asynchronous validation or
// storage. Neither canvases nor host-specific options enter the archive.
export async function captureGallery(entries,{position,maxBytes,signal,blobs=false}={}){
  const {rows,members}=await bind(entries,{position,maxBytes,signal,blobs})
  return {position:encode(rows),entries:members.map(({key,source,take})=>({key,source,take}))}
}
export function sameGallery(left,right){
  const a=decode(left),b=decode(right)
  if(a.size!==b.size)return false
  for(const [key,row] of a){
    const other=b.get(key)
    if(!other||!equal(row.painting,other.painting)||!equal(row.mark.subarray(12,44),other.mark.subarray(12,44)))return false
  }
  return true
}

export async function saveGalleryMark(entries,options={}){
  return encode((await bind(entries,options)).rows)
}
export async function restoreGalleryMark(entries,position,options={}){
  check(position!==undefined)
  const {members,missing}=await bind(entries,{...options,position})
  return {times:new Map(members.map(m=>[m.key,m.timeUs])),missing}
}

export async function recordingGallery(entries,options={}){
  const {signal,pool,onError=console.error}=options
  const {rows,members,missing}=await bind(entries,options)
  const active=new Map(),canvases=new Set()
  let started,stopping,closed,busy=false,ready=false,frozen
  // The host owns the time origin. Even a worker that never answers a
  // pause cannot change the requested stop instant or strand a position.
  function elapsedAt(stop){
    return BigInt(Math.round(stop*1000))-BigInt(Math.round(started*1000))
  }
  function checkpoint(){
    if(frozen)return frozen.slice()
    return encode(rows,started===undefined?0n:elapsedAt(stopping??performance.now()))
  }
  function close(){
    if(!closed){
      frozen=checkpoint()
      signal?.removeEventListener('abort',close)
      closed=Promise.all([...active.values()].map(v=>v.close()))
      active.clear()
      canvases.clear()
    }
    return closed
  }
  function failed(error){
    if(closed)return
    close()
    if(ready)queueMicrotask(()=>onError(error,checkpoint()))
  }
  try{
    for(const {canvas} of members){
      check(canvas&&!canvases.has(canvas))
      canvases.add(canvas)
    }
    for(const {key,canvas,source,take,timeUs,options:settings} of members){
      const params={...settings,take,timeUs,signal,onError:failed,onShutdown:failed}
      const player=await (pool?pool.open(canvas,source,params):playback(canvas,source,params))
      if(closed){await player.close();throw Error('Gallery closed during admission')}
      active.set(key,player)
    }
    signal?.throwIfAborted()
    signal?.addEventListener('abort',close,{once:true})
    ready=true
  }catch(error){await close();throw error}

  async function exclusive(operation){
    if(closed||busy)throw Error(closed?'Gallery closed':'Gallery busy')
    busy=true
    try{return await operation()}
    catch(error){failed(error);await closed;throw error}
    finally{busy=false}
  }
  async function pause(){
    if(started===undefined)return
    const stop=stopping=performance.now()
    const elapsed=elapsedAt(stop)
    await Promise.all([...active].map(async([key,player])=>{
      const {timeUs}=rows.get(key)
      if(timeUs===max)return
      const state=await player.pauseAt(stop)
      if(state.timeUs!==add(timeUs,elapsed))throw Error('Gallery lost synchronisation')
    }))
    for(const row of rows.values())row.timeUs=add(row.timeUs,elapsed)
    started=stopping=undefined
  }
  return Object.freeze({
    missing:Object.freeze(missing),
    checkpoint,
    async reopen(replacements,settings={}){
      if(!closed)throw Error('Close the gallery before reopening')
      await closed
      return recordingGallery(replacements,{pool,onError,maxBytes:options.maxBytes,
        allowMissing:options.allowMissing,...settings,position:checkpoint()})
    },
    play:()=>exclusive(async()=>{
      if(started!==undefined)return
      started=performance.now()
      await Promise.all([...active.values()].map(v=>v.playAt(started,{follow:true})))
    }),
    pause:()=>exclusive(pause),
    save:()=>exclusive(async()=>{await pause();return encode(rows)}),
    snapshot(key,options){
      if(closed||busy||!active.has(key))throw Error('Gallery member unavailable')
      return active.get(key).snapshot(options)
    },
    close
  })
}
