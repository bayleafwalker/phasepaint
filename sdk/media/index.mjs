// PP01 media discovery. No DOM, network, player or executable package sections.
const MiB=1024*1024
const bounds={maxBytes:36*MiB,maxDecodedBytes:35*MiB,maxWidth:3440000,maxHeight:1440000}
const check=(ok,message)=>{if(!ok)throw new RangeError(message)}
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
const read=(b,i)=>view(b).getUint32(i,true)
const write=(b,i,v)=>view(b).setUint32(i,v,true)
const tag=(b,i=0)=>String.fromCharCode(...b.subarray(i,i+4))
const text=new TextEncoder()
const table=Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0)
  return i
})
// Slicing by eight removes the per-byte dependency on the previous CRC.
// Small requests use only the original table. Larger data can start at any
// offset, including a PP01 section after variable-length UTF-8 metadata.
let slices
function crcStep(bytes,n){
  let i=0
  if(bytes.length>=1024){
    if(!slices){
      slices=new Uint32Array(8*256)
      slices.set(table)
      for(let j=256;j<slices.length;j++){
        const prior=slices[j-256]
        slices[j]=(prior>>>8)^table[prior&255]
      }
    }
    const t=slices,v=view(bytes)
    for(;i+8<=bytes.length;i+=8){
      const a=v.getUint32(i,true)^n,b=v.getUint32(i+4,true)
      n=t[1792+(a&255)]^t[1536+((a>>>8)&255)]^t[1280+((a>>>16)&255)]^t[1024+(a>>>24)]^
        t[768+(b&255)]^t[512+((b>>>8)&255)]^t[256+((b>>>16)&255)]^t[b>>>24]
    }
  }
  for(;i<bytes.length;i++)n=table[(n^bytes[i])&255]^(n>>>8)
  return n
}
export function checkGrid(info,width,height,w,h){
  if(info.maxGridPixels===undefined)return 1
  const lines=Math.floor(info.maxGridPixels/Math.min(width,w))
  const passes=Math.ceil(Math.min(height,h)/lines)
  if(passes>(info.maxGridStrips??1))
    throw Object.assign(RangeError('View exceeds the indexed grid budget'),{code:'PP_WORK_LIMIT'})
  return passes
}
export function crc(bytes){
  return ~crcStep(bytes,-1)>>>0
}

function copy(source,limit){
  if(source instanceof ArrayBuffer)source=new Uint8Array(source)
  check(source instanceof Uint8Array&&source.length>=4&&source.length<=limit,'Invalid media byte length')
  return new Uint8Array(source)
}

// Feed a private snapshot through a bounded cursor. consume(null,n) skips
// bytes without retaining them. An early return still cancels the stream.
async function withGzip(bytes,size,visit,checkpoint,yieldValidation){
  let cursor=0
  const stream=new ReadableStream({
    pull(controller){
      const end=Math.min(cursor+16384,bytes.length)
      controller.enqueue(bytes.subarray(cursor,end))
      cursor=end
      if(cursor===bytes.length)controller.close()
    }
  })
  const reader=stream.pipeThrough(new DecompressionStream('gzip')).getReader()
  const interval=MiB
  let chunk,at=0,used=0,checksum=-1,next=interval
  async function consume(dst,n=dst.length){
    check(n<=size-used,'Truncated gzip output')
    for(let i=0;i<n;){
      if(!chunk||at===chunk.length){
        if(yieldValidation&&used>=next){
          await yieldValidation()
          next=used+interval
        }
        const {done,value}=await reader.read()
        checkpoint?.()
        check(!done,'Invalid gzip trailer')
        chunk=value
        at=0
        check(chunk.length<=size-used,'Excess gzip output')
        checksum=crcStep(chunk,checksum)
      }
      const len=Math.min(n-i,chunk.length-at)
      if(dst)dst.set(chunk.subarray(at,at+len),i)
      i+=len
      at+=len
      used+=len
    }
  }
  try{
    const result=await visit(consume)
    check(used===size&&(await reader.read()).done&&(~checksum>>>0)===read(bytes,bytes.length-8),
      'Invalid gzip trailer')
    return result
  }finally{await reader.cancel().catch(()=>{})}
}

// Optional gzip FEXTRA. Other gzip readers skip the entire subfield.
// The word count is an allocation hint only. Check it against every block.
export class WrongExtent extends Error {}
class Peeked{constructor(tag){this.tag=tag}}
function wordHint(bytes,max){
  if(bytes.length<32||bytes[3]!==4||read(bytes,10)!==0x5051000c||
     bytes[14]!==8||bytes[15]!==0||tag(bytes,16)!=='QFP2')return 0
  const n=read(bytes,20)
  return n>=6+1720*720&&n<=Math.min(max,32*MiB)/4?n:0
}

// Capture only the immutable wire, never the first decoder or its cursor.
function layerReplay(bytes,size){
  return (dst,checkpoint,pause)=>withGzip(bytes,size,consume=>consume(dst),checkpoint,pause)
}

// Shared cursor for the trusted worker. The worker consumes every byte
// before announcing success, including the final gzip trailer check.
export function streamGzip(bytes,size,visit){
  check(bytes instanceof Uint8Array&&bytes.length>=18&&bytes.length<=36*MiB&&
    size>=4&&size<=35*MiB&&read(bytes,bytes.length-4)===size,'Invalid gzip size')
  return withGzip(bytes,size,visit)
}

async function inflate(bytes,max,openStream,openLayer,yieldValidation,expandLayer){
  if(bytes[0]!==31||bytes[1]!==139){
    check(bytes.length<=max,'Decoded size exceeds limit')
    return {bytes}
  }
  check(bytes.length>=18,'Truncated gzip')
  const size=read(bytes,bytes.length-4)
  check(size>=4&&size<=max,'Invalid gzip decoded size')
  // Large canvases have no in-place or worker reader. Look before choosing one.
  const large=(openLayer||expandLayer)&&size>=MiB&&['LFB2','LFD2'].includes(
    await withGzip(bytes,size,async consume=>{
      const prefix=new Uint8Array(4)
      await consume(prefix)
      throw new Peeked(tag(prefix))
    }).catch(error=>{
      if(error instanceof Peeked)return error.tag
      throw error
    }))
  if(large){openLayer=undefined;expandLayer=undefined}
  if(expandLayer&&size>=MiB){
    check(size<=32*MiB&&size%4===0,'Invalid layer length')
    const fill=async dst=>{
      if(!await expandLayer(bytes.slice(),dst))
        await withGzip(bytes,size,consume=>consume(dst),undefined,yieldValidation)
      // Large canvases have no in-place reader, so only the copying path takes them.
      check(['LFB1','LFD1',...(openLayer?[]:['LFB2','LFD2'])].includes(tag(dst)),'Expected layered detail')
    }
    if(!openLayer){
      const out=new Uint8Array(size)
      await fill(out)
      return {bytes:out}
    }
    let descriptor
    const result=await openLayer(size,async dst=>{
      await fill(dst)
      descriptor=describe(dst,max)
    },layerReplay(bytes,size))
    return {...result,descriptor}
  }
  const attempt=hint=>withGzip(bytes,size,async consume=>{
    const prefix=new Uint8Array(4)
    await consume(prefix)
    const format=tag(prefix)
    if(openStream&&(format==='QFP1'||format==='QFP2')){
      const replay=(visit,checkpoint,pause)=>withGzip(bytes,size,visit,checkpoint,pause)
      return openStream({format,prefix,size,max,consume,replay,hint})
    }
    if(openLayer&&(format==='LFB1'||format==='LFD1')){
      let descriptor
      const result=await openLayer(size,async dst=>{
        dst.set(prefix)
        await consume(dst.subarray(4))
        descriptor=describe(dst,max)
      },layerReplay(bytes,size))
      return {...result,descriptor}
    }
    const out=new Uint8Array(size)
    out.set(prefix)
    await consume(out.subarray(4))
    return {bytes:out}
  },undefined,yieldValidation)
  const hint=wordHint(bytes,max)
  let result
  try{result=await attempt(hint)}catch(error){
    if(!hint||!(error instanceof WrongExtent))throw error
    result=await attempt(0)
  }
  // Finish checking and releasing the directory pass before the replay.
  return result.finish?result.finish():result
}

// Independently bounded raw or gzip sections for regional readers.
export async function decodeSection(bytes,maximum){
  check(bytes instanceof Uint8Array&&Number.isSafeInteger(maximum)&&maximum>0&&maximum<=35*MiB,"Invalid section limit")
  return (await inflate(bytes,maximum)).bytes
}

export function indexedBlockLength(kind,n,used,max){
  check(kind<=6&&n>0&&used+n<=Math.min(max,32*MiB)/4,'Invalid QFP2 expansion')
  if(kind===3||kind===4)check(n%kind===0&&n/kind<=2048,'Invalid QFP2 table')
  return kind===1?1024+n:kind===2?n*2:kind===6?8:n*4
}

// Access only structural words. References point strictly backwards, so
// even chained rotations need no recursion or full 32 MiB expansion.
export function indexedBlocks(bytes,max=32*MiB){
  const v=view(bytes),count=read(bytes,4)
  check(count>=1&&count<=2048,'Invalid QFP2 block count')
  let pos=8,used=0
  const blocks=[]
  for(let i=0;i<count;i++){
    check(pos+8<=bytes.length,'Missing QFP2 block')
    const kind=v.getUint32(pos,true),n=v.getUint32(pos+4,true)
    pos+=8
    const end=pos+indexedBlockLength(kind,n,used,max)
    check(end<=bytes.length,'Truncated QFP2 block')
    if(kind===6)check(n>384&&v.getUint32(pos,true)+n<=used&&v.getUint32(pos+4,true)<384,'Invalid QFP2 reference')
    blocks.push({kind,n,pos,start:used})
    pos=end
    used+=n
  }
  check(pos===bytes.length&&used>=6+1720*720,'Invalid QFP2 length')
  return {blocks,length:used}
}

function indexedWords(bytes,max){
  const {blocks,length:used}=indexedBlocks(bytes,max)
  const v=view(bytes),count=blocks.length
  const get=i=>{
    check(i>=0&&i<used,'Truncated QFP2 directory')
    for(;;){
      let l=0,r=count
      while(l+1<r){
        const m=(l+r)>>1
        if(blocks[m].start<=i)l=m
        else r=m
      }
      const block=blocks[l],{kind,n,pos,start}=block,j=i-start
      if(kind===6){
        const first=n-384
        i=v.getUint32(pos,true)+(j<first?j:first+(j-first+v.getUint32(pos+4,true))%384)
        continue
      }
      if(kind===1)return v.getUint32(pos+4*bytes[pos+1024+j],true)
      if(kind===2)return v.getUint16(pos+2*j,true)
      if(kind===5||(kind===3&&j%3===0)){
        // Cache a prefix every 256 deltas to bound repeated lookups.
        const k=kind===5?j:j/3
        const prefix=block.prefix??=[0]
        while(prefix.length<=k>>8){
          const from=(prefix.length-1)*256
          let sum=prefix.at(-1)
          for(let a=from;a<from+256;a++)sum+=v.getUint32(pos+4*a,true)
          prefix.push(sum>>>0)
        }
        let sum=prefix[k>>8]
        for(let a=k&~255;a<=k;a++)sum+=v.getUint32(pos+4*a,true)
        return sum>>>0
      }
      const column=kind===3||kind===4?(j%kind)*(n/kind)+Math.floor(j/kind):j
      return v.getUint32(pos+4*column,true)
    }
  }
  return {get,length:used}
}

// LF01 is terminal and forbids sprites. Walk the track headers before
// trusting a candidate marker, which could also occur inside a LIFT curve.
function indexedRate({get,length},tracks,sprites){
  if(!tracks||sprites)return 12
  const marker=length-2-4*tracks
  if(get(marker)!==0x3130464c)return 12
  let at=6+1720*720
  for(let i=0;i<tracks;i++){
    const n=get(at),words=get(at+1),banks=get(at+2)
    check(n>0&&n<=1720*720&&words>0&&words<=4096&&banks>0&&banks<=24,'Invalid QFP track')
    at+=3+2*n+words*banks+384
  }
  at+=384
  for(const tag of [0x534b4c43,0x544e4954])if(at<marker&&get(at)===tag)at+=1+tracks
  if(at!==marker)return 12
  const hz=get(at+1)
  check(hz>0&&hz<=1000,'Invalid LF01 rate')
  return hz
}

const spatial=[
  {renderer:'mail',width:68800,height:28800,hz:240},
  {renderer:'field',width:3440000,height:1440000,hz:12}
]
export function spatialMedia(renderer){
  const id=spatial.findIndex(p=>p.renderer===renderer)
  check(id>=0,'Unknown spatial renderer')
  return Uint8Array.of(...text.encode('SP01'),id+1,0,0,0)
}

function describe(bytes,max){
  const format=tag(bytes)
  if(format==='SP01'){
    const entry=bytes.length===8&&spatial[read(bytes,4)-1]
    check(entry,'Unknown spatial renderer')
    return {format,profile:'spatial',clockCount:0,...entry}
  }
  check(bytes.length>=32,'Truncated media header')
  if(['LFB1','LFB2','LFD1','LFD2'].includes(format)){
    const large=format==='LFB2'||format==='LFD2'
    const [,width,height,hz,clockCount,layers,events]=Array.from({length:7},(_,i)=>read(bytes,4*i))
    check(bytes.length<=32*MiB&&bytes.length%4===0&&width>=1&&width<=(large?1048576:1720)&&height>=1&&height<=(large?1048576:720)&&
      width*height<=4294967295&&hz>=1&&hz<=1000&&clockCount<=64&&layers>=1&&layers<=64&&events<=64&&
      (8+3*clockCount+54*events+5*layers)*4<=bytes.length,'Invalid layers header')
    return {format,profile:'layers',width,height,hz,clockCount,renderer:null}
  }
  check(format==='QFP1'||format==='QFP2','Unknown media format')
  if(format==='QFP1')check(bytes.length>=4*(6+1720*720)&&bytes.length<=32*MiB&&bytes.length%4===0,'Invalid QFP1 length')
  const words=format==='QFP2'?indexedWords(bytes,max):{get:i=>read(bytes,4*i),length:bytes.length/4}
  const [magic,width,height,period,tracks,sprites]=Array.from({length:6},(_,i)=>words.get(i))
  check(magic===0x31504651&&width===1720&&height===720&&period===384&&tracks<=64&&sprites<=128,'Invalid indexed header')
  return {format,profile:'indexed',width,height,hz:indexedRate(words,tracks,sprites),clockCount:0,tracks,renderer:null}
}

function readMetadata(bytes){
  const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  const value=JSON.parse(source)
  // META is flat. Count fields outside strings before relying on JSON.parse's
  // last-key-wins behaviour. Escaped spellings of a key count as duplicates too.
  const fields=source.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length-1
  check(value && fields===Object.keys(value).length,'Ambiguous metadata')
  return value
}

function metadata(value,count){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).every(k=>k==='title'||k==='clocks'),'Unknown metadata')
  const {title='',clocks=Array.from({length:count},(_,i)=>'clock-'+i)}=value
  check(typeof title==='string'&&title.length<=256&&title.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(title),'Invalid title')
  check(Array.isArray(clocks)&&clocks.length===count&&new Set(clocks).size===count,'Invalid clock bindings')
  for(const name of clocks)check(typeof name==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(name),'Invalid clock name')
  return {title,clocks:Object.freeze([...clocks])}
}

export const directoryBytes=48
export function readDirectory(input,totalBytes){
  const bytes=copy(input,directoryBytes)
  check(bytes.length===directoryBytes&&tag(bytes)==='PP01'&&totalBytes<=bounds.maxBytes&&
    read(bytes,4)===totalBytes&&read(bytes,8)===2&&read(bytes,12)===0,'Invalid PP01 header')
  let start=directoryBytes
  const parts=['META','DATA'].map((name,i)=>{
    const at=16+i*16,size=read(bytes,at+8)
    check(tag(bytes,at)===name&&read(bytes,at+4)===start&&size>0&&
      size<=totalBytes-start&&(i!==0||size<=8192),'Invalid PP01 directory')
    const entry=Object.freeze({name,offset:start,length:size,crc32:read(bytes,at+12)})
    start+=size
    return entry
  })
  check(start===totalBytes,'Trailing PP01 data')
  return Object.freeze(parts)
}
// Combine the prefix and verified DATA checksums without reading DATA twice.
// Each cached column advances one bit of CRC state by 2^k zero bytes.
// The DATA checksum already includes the initial and final complements.
const shifts=[]
function advance(columns,n){
  let out=0
  for(let i=0;n;i++,n>>>=1)if(n&1)out^=columns[i]
  return out
}
function packageCRC(wire,data,dataCRC){
  let n=crc(wire.subarray(0,wire.length-data.length))
  for(let k=0,len=data.length;len;k++,len>>>=1){
    if(!shifts[k]){
      const prev=shifts[k-1]
      shifts[k]=prev?prev.map(v=>advance(prev,v)):
        Uint32Array.from({length:32},(_,i)=>((1<<i)>>>8)^table[(1<<i)&255])
    }
    if(len&1)n=advance(shifts[k],n)
  }
  return (n^dataCRC)>>>0
}
// Keep the checked bytes private across host scheduling points. No
// identity, section or decoder is published until both CRCs agree.
async function sections(bytes,yieldValidation){
  const parts=[]
  for(const {offset,length,crc32} of readDirectory(bytes.subarray(0,directoryBytes),bytes.length)){
    const part=bytes.subarray(offset,offset+length)
    let n=-1,i=0
    if(yieldValidation){
      for(;i+MiB<length;i+=MiB){
        n=crcStep(part.subarray(i,i+MiB),n)
        await yieldValidation()
      }
    }
    check((~crcStep(part.subarray(i),n)>>>0)===crc32,'PP01 checksum mismatch')
    parts.push(part)
  }
  return parts
}

export async function openMedia(input,limits={}){
  return (await prepareMedia(input,limits)).media
}

// The request binding and renderer must see the same private snapshot.
// Return the validated panorama as well so the host can reuse its geometry.
export async function prepareMedia(input,limits,panoramaLimits,identity,openStream,openLayer,yieldValidation,expandLayer){
  const policy={...bounds,...limits}
  for(const [key,n] of Object.entries(policy))
    check(Object.hasOwn(bounds,key)&&Number.isSafeInteger(n)&&n>0&&n<=bounds[key],'Invalid media limit '+key)
  const wire=copy(input,policy.maxBytes)
  const packaged=tag(wire)==='PP01'
  const [meta,data]=packaged?await sections(wire,yieldValidation):[null,wire]
  if(identity){
    identity.id=packaged&&data.length>=4096?packageCRC(wire,data,read(wire,44)):crc(wire)
    identity.size=wire.length
  }
  const {bytes,first,reopen,descriptor}=await inflate(data,policy.maxDecodedBytes,openStream,openLayer,yieldValidation,expandLayer)
  const panoramic=bytes&&['PN01','PV01'].includes(tag(bytes))
  const panorama=panoramic?(await import('../panorama/index.mjs')).openPanorama(bytes,panoramaLimits):null
  const info=descriptor??panorama?.info??describe(bytes,policy.maxDecodedBytes)
  check(info.width<=policy.maxWidth&&info.height<=policy.maxHeight,'World exceeds limits')
  const names=panoramic&&!meta?{}:metadata(meta?readMetadata(meta):{},info.clockCount)
  if(panoramic&&meta)check(info.title===names.title&&info.clocks.every((name,i)=>name===names.clocks[i]),
    'Conflicting panorama metadata')
  return {media:Object.freeze({...info,...names,bytes,packaged}),panorama,first,reopen,wireBytes:wire.byteLength}
}

export async function packMedia(input,options={}, {indexedHint=false}={}){
  // The revision reader already returns a complete uncompressed program.
  // Frame it synchronously, with one copy into the outgoing PP01. Shared
  // buffers still go through the private snapshot path below.
  const raw=input instanceof ArrayBuffer?new Uint8Array(input):input
  if(!indexedHint&&raw instanceof Uint8Array&&raw.buffer instanceof ArrayBuffer&&
      ['LFB1','LFB2','LFD1','LFD2'].includes(tag(raw))){
    const {clockCount}=describe(raw,bounds.maxDecodedBytes)
    return frame(raw,options,clockCount)
  }
  let data=copy(input,bounds.maxBytes)
  check(tag(data)!=='PP01','Nested packages are unsupported')
  const {clockCount,format,clocks,title,bytes}=await openMedia(data)
  if(indexedHint){
    check(format==='QFP2'&&data[0]===31&&data[1]===139&&data[3]===0,
      'Indexed hint requires QFP2 gzip without optional headers')
    const sized=new Uint8Array(data.length+14)
    sized.set(data.subarray(0,10))
    sized[3]=4
    sized.set([12,0,81,80,8,0,81,70,80,50],10)
    write(sized,20,indexedBlocks(bytes).length)
    sized.set(data.subarray(10),24)
    data=sized
  }
  if(format==='PN01'){
    check(!Object.keys(options).length,'Panorama already declares title and clocks')
    options={title,clocks}
  }
  return frame(data,options,clockCount)
}

function frame(data,options,clockCount){
  const meta=text.encode(JSON.stringify(metadata(options,clockCount)))
  const size=directoryBytes+meta.length+data.length
  check(size<=bounds.maxBytes,'Package exceeds wire limit')
  const out=new Uint8Array(size)
  out.set(text.encode('PP01'))
  write(out,4,size)
  write(out,8,2)
  let start=directoryBytes
  for(const [at,key,part] of [[16,'META',meta],[32,'DATA',data]]){
    out.set(text.encode(key),at)
    write(out,at+4,start)
    write(out,at+8,part.length)
    write(out,at+12,crc(part))
    out.set(part,start)
    start+=part.length
  }
  return out
}
