// Optional browser host adapter. Each operation closes its connection.
// The renderer never opens a database or chooses a persistence policy.
import {captureGallery,restoreGalleryMark,advanceGalleryMark,sameGallery} from './recording-gallery.mjs'
import {admitTake} from './playback-core.mjs'
import {load} from './host.mjs'

const database='phasepaint-recordings-v1'
const maxDefault=64*1024*1024
function check(value,message='Invalid stored gallery'){
  if(!value)throw RangeError(message)
}
function connect(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(database,1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('positions')
      req.result.createObjectStore('media')
    }
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}

// No asynchronous work inside the transaction apart from IDB requests.
// The expected revision is compared under the same lock as the write.
async function transact(key,write,media,signal,operation){
  check(typeof key==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(key),'Invalid storage key')
  signal?.throwIfAborted()
  const db=await connect()
  try{
    signal?.throwIfAborted()
    return await new Promise((resolve,reject)=>{
      const stores=media?['positions','media']:['positions']
      const tx=write?db.transaction(stores,'readwrite',{durability:'strict'}):db.transaction(stores)
      const positions=tx.objectStore('positions')
      const assets=media?tx.objectStore('media'):null
      let failure,result
      function cancel(){
        try{tx.abort();failure=signal.reason}catch{}
      }
      signal?.addEventListener('abort',cancel,{once:true})
      tx.oncomplete=()=>{
        signal?.removeEventListener('abort',cancel)
        resolve(result)
      }
      tx.onabort=()=>{
        signal?.removeEventListener('abort',cancel)
        reject(failure??tx.error??Error('Gallery transaction aborted'))
      }
      const read=positions.get(key)
      read.onsuccess=()=>{
        try{result=operation(read.result,positions,assets)}
        catch(error){failure=error;tx.abort()}
      }
    })
  }finally{db.close()}
}
function expect(record,revision){
  if(record===undefined?revision!==null:typeof revision!=='string'||revision!==record.revision)
    throw Object.assign(Error('Gallery revision changed'),{code:'PP_STALE_GALLERY'})
}
function latest(record){
  for(const position of [record.current,record.previous]){
    if(!position)continue
    try{
      if(sameGallery(record.identity,position))return position
    }catch{}
  }
  throw Error('No valid gallery position')
}

// Omit revision only when creating a new slot. Replacements validate
// all recordings including future camera budgets before touching storage.
export async function installGallery(key,entries,{revision=null,position,maxBytes,signal,limits,work}={}){
  const copy=await captureGallery(entries,{position,maxBytes,signal,blobs:true})
  const media=[],groups=new Map()
  let bytes=0,storedBytes=0
  for(const {key,source,take} of copy.entries){
    if(!groups.has(source)){
      groups.set(source,[])
      storedBytes+=source.size
    }
    groups.get(source).push(take)
    bytes+=source.size+take.length
    storedBytes+=take.length
    media.push({key,source,take:new Blob([take])})
  }
  // Validate one scene at a time. Every take still has its own future
  // camera checks. The single IDB put preserves repeated Blob references.
  for(const [source,takes] of groups){
    signal?.throwIfAborted()
    const scene=await load(source,{portable:true,privateRenderer:true,
      patches:limits?.maxPixels?'auto':false,limits,signal})
    try{
      for(const take of takes)admitTake(scene,take,work)
    }finally{scene.close()}
  }
  return transact(key,true,true,signal,(record,positions,assets)=>{
    expect(record,revision)
    const next=crypto.randomUUID()
    assets.put(media,key)
    positions.put({revision:next,identity:copy.position,current:copy.position,bytes},key)
    return {revision:next,bytes,storedBytes}
  })
}

export async function commitGallery(key,revision,position,{signal}={}){
  const current=advanceGalleryMark(position,0n)
  return transact(key,true,false,signal,(record,positions)=>{
    check(typeof revision==='string')
    expect(record,revision)
    check(sameGallery(record.identity,current),'Recording gallery changed')
    const previous=latest(record)
    if(previous===record.current&&current.every((byte,i)=>byte===previous[i]))return revision
    const next=crypto.randomUUID()
    positions.put({...record,current,previous,revision:next},key)
    return next
  })
}

// If media was evicted independently, the caller can still bind the
// surviving position to the original files before replacing the slot.
export async function readGalleryPosition(key,{signal}={}){
  return transact(key,false,false,signal,record=>{
    if(record===undefined)return null
    check(typeof record.revision==='string')
    const position=latest(record)
    return {revision:record.revision,position,recovered:position!==record.current}
  })
}

export async function readGallery(key,{signal,maxBytes=maxDefault,blobs=false}={}){
  check(Number.isSafeInteger(maxBytes)&&maxBytes>0,'Invalid gallery asset budget')
  const result=await transact(key,false,true,signal,(record,_,assets)=>{
    if(record===undefined)return null
    check(typeof record.revision==='string'&&Number.isSafeInteger(record.bytes)&&record.bytes>0)
    check(record.bytes<=maxBytes,'Gallery asset budget exceeded')
    const position=latest(record)
    return {revision:record.revision,position,recovered:position!==record.current,
      bytes:record.bytes,request:assets.get(key)}
  })
  if(!result)return null
  const {request,...info}=result
  const media=request.result
  check(Array.isArray(media)&&media.length>0&&media.length<=128)
  let bytes=0
  for(const {source,take} of media){
    check(source instanceof Blob&&source.size>0&&source.size<=36*1024*1024&&
      take instanceof Blob&&take.size>=80&&take.size<=8*1024*1024)
    bytes+=source.size+take.size
    check(bytes<=maxBytes,'Gallery asset budget exceeded')
  }
  check(bytes===info.bytes)
  const entries=[]
  for(const {key,source,take} of media){
    signal?.throwIfAborted()
    entries.push({key,source:blobs?source:new Uint8Array(await source.arrayBuffer()),take:new Uint8Array(await take.arrayBuffer())})
  }
  if(blobs){
    const snapshot=await captureGallery(entries,{position:info.position,maxBytes,signal,blobs:true})
    return {...info,entries:snapshot.entries}
  }
  await restoreGalleryMark(entries,info.position,{maxBytes,signal})
  return {...info,entries}
}

export async function removeGallery(key,revision,{signal}={}){
  check(typeof revision==='string')
  return transact(key,true,true,signal,(record,positions,assets)=>{
    expect(record,revision)
    positions.delete(key)
    assets.delete(key)
  })
}

// A burst of saves needs at most one in-flight write and one pending
// position. Requests sharing the pending slot resolve to its newest save.
export function galleryWriter(key,revision,{signal}={}){
  check(typeof revision==='string')
  let pending,active=false
  async function drain(){
    active=true
    while(pending){
      const job=pending
      pending=undefined
      try{
        revision=await commitGallery(key,revision,job.position,{signal})
        job.resolve(revision)
      }catch(error){
        job.reject(error)
        pending?.reject(error)
        pending=undefined
      }
    }
    active=false
  }
  return Object.freeze({
    get revision(){return revision},
    save(gallery){
      try{
        signal?.throwIfAborted()
        const position=advanceGalleryMark(gallery.checkpoint(),0n)
        if(!pending){
          let resolve,reject
          const promise=new Promise((yes,no)=>{resolve=yes;reject=no})
          pending={promise,resolve,reject}
        }
        pending.position=position
        const {promise}=pending
        if(!active)void drain()
        return promise
      }catch(error){return Promise.reject(error)}
    }
  })
}
