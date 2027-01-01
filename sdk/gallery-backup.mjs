// Canonical, stored ZIP. Entries are consumed as byte slices, never paths.
// Ordinals preserve display order and separate case-sensitive member keys.
import {captureGallery} from './recording-gallery.mjs'
import {crc} from './media/index.mjs'

const MiB=1024*1024
const encoder=new TextEncoder()
const check=ok=>{if(!ok)throw RangeError('Invalid gallery backup')}
function fields(...values){
  const b=new Uint8Array(values.length*2),v=new DataView(b.buffer)
  values.forEach((value,i)=>v.setUint16(i*2,value,true))
  return b
}
const wide=n=>[n&65535,n>>>16]
function headers(name,data,offset){
  const bytes=encoder.encode(name)
  const shared=[10,0,0,0,33,...wide(crc(data)),...wide(data.length),...wide(data.length),bytes.length,0]
  return {
    local:Uint8Array.of(...fields(0x4b50,0x0403,...shared),...bytes),
    central:Uint8Array.of(...fields(0x4b50,0x0201,20,...shared,0,0,0,0,0,...wide(offset)),...bytes)
  }
}
function end(directory,offset){
  const size=directory.reduce((n,b)=>n+b.length,0)
  return fields(0x4b50,0x0605,0,0,directory.length,directory.length,...wide(size),...wide(offset),0)
}
const prefix=i=>String(i).padStart(3,'0')+'-'
export async function galleryBackup(entries,position,{shared=false}={}){
  check(typeof shared==='boolean')
  const snapshot=await captureGallery(entries,{position})
  const parts=[],directory=[]
  let offset=0
  function add(name,data){
    const {local,central}=headers(name,data,offset)
    parts.push(local,data)
    directory.push(central)
    offset+=local.length+data.length
  }
  add('position.tg',snapshot.position)
  // TG01 rows are in ASCII key order. Use the already verified digest
  // for candidate lookup and compare exact bytes before emitting a link.
  const identities=new Map(),originals=new Map()
  if(shared){
    snapshot.entries.map(row=>row.key).sort().forEach((key,i)=>{
      const start=72+i*144
      identities.set(key,String.fromCharCode(...snapshot.position.subarray(start,start+32)))
    })
  }
  snapshot.entries.forEach(({key,source,take},i)=>{
    const identity=identities.get(key)
    const prior=originals.get(identity)
    if(prior&&prior.source.length===source.length&&source.every((v,k)=>v===prior.source[k]))
      add(prefix(i)+key+'.rf',Uint8Array.of(prior.i))
    else{
      add(prefix(i)+key+'.pp',source)
      if(shared)originals.set(identity,{source,i})
    }
    add(prefix(i)+key+'.tk',take)
  })
  return new Blob([...parts,...directory,end(directory,offset)],{type:'application/zip'})
}

export async function readGalleryBackup(blob,{maxMembers=128,maxBytes=64*MiB,signal}={}){
  check(Number.isInteger(maxMembers)&&maxMembers>=1&&maxMembers<=128)
  check(Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=64*MiB)
  check(blob instanceof Blob&&blob.size<=maxBytes+80*1024)
  const directory=[],entries=[],originals=[]
  let offset=0,remaining=maxBytes
  async function read(pos,length){
    signal?.throwIfAborted()
    check(pos+length<=blob.size)
    const b=new Uint8Array(await blob.slice(pos,pos+length).arrayBuffer())
    check(b.length===length)
    return b
  }
  async function match(expected){
    const b=await read(offset,expected.length)
    check(b.every((x,i)=>x===expected[i]))
    offset+=b.length
  }
  async function member(limit,expected){
    const header=await read(offset,30),v=new DataView(header.buffer)
    const size=v.getUint32(18,true),len=v.getUint16(26,true)
    check(size>0&&size<=limit&&len>0&&len<=71)
    const name=String.fromCharCode(...await read(offset+30,len))
    if(expected)check(name===expected)
    else check(/^[0-9]{3}-[A-Za-z0-9._-]{1,64}\.(?:pp|rf)$/.test(name)&&name.startsWith(prefix(entries.length)))
    if(name.endsWith('.rf'))check(size===1)
    const data=await read(offset+30+len,size)
    const {local,central}=headers(name,data,offset)
    await match(local)
    offset+=size
    directory.push(central)
    return {name,data}
  }
  const {data:position}=await member(18444,'position.tg')
  check(position.length>=156)
  const count=new DataView(position.buffer).getUint32(4,true)
  check(count>0&&count<=maxMembers&&position.length===12+144*count)
  while(entries.length<count){
    const {name,data}=await member(Math.min(36*MiB,remaining))
    const ref=name.endsWith('.rf')
    const source=ref?originals[data[0]]:data
    check(source&&source.length<=remaining)
    originals.push(ref?null:data)
    remaining-=source.length
    const {data:take}=await member(Math.min(8*MiB,remaining),name.slice(0,-2)+'tk')
    remaining-=take.length
    entries.push({key:name.slice(4,-3),source,take})
  }
  const trailer=end(directory,offset)
  for(const entry of directory)await match(entry)
  await match(trailer)
  check(offset===blob.size)
  return captureGallery(entries,{position,maxBytes,signal})
}
