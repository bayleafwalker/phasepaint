// PI01 carries independently retrievable subsets of PN01. A host owns I/O.
// Filtering is conservative over every sample and every valid clock override.
import {coversUnion,missingView,contains} from './coverage.mjs'
import {openPanorama} from './index.mjs'
import {crc,decodeSection,packMedia} from '../media/index.mjs'
import {requestCodec} from '../media/record.mjs'
import {openEdition} from '../request.mjs'

const encode=s=>new TextEncoder().encode(s)
const decode=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)
const check=(ok,msg='Invalid panorama index')=>{if(!ok)throw RangeError(msg)}
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const MiB=1048576,headerSize=16,maximum=8*MiB
const program=o=>encode('PN01'+JSON.stringify(o))
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
const list=(v,n)=>Array.isArray(v)&&v.length===n
function extent(points){
  let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
  for(let i=0;i<points.length;i+=2){
    x=Math.min(x,points[i]);y=Math.min(y,points[i+1])
    r=Math.max(r,points[i]);b=Math.max(b,points[i+1])
  }
  return [x,y,r,b]
}
function bounds(group,item){
  const [clock,,path]=group
  const p=extent(clock<0?path.slice(0,2):path),s=extent(item.slice(2))
  return p.map((x,i)=>x+s[i])
}
function union(items){
  return extent(items.flatMap(item=>item.box))
}
async function compact(bytes){
  const data=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const compressed=new Uint8Array(await new Response(data).arrayBuffer())
  return compressed.length<bytes.length?compressed:bytes
}

export async function packRegions(input,{pageShapes=64}={}){
  check(integer(pageShapes,16,256),'Invalid page size')
  const scene=openPanorama(input)
  scene.close()
  check(!scene.info.coverage,'Cannot index a partial panorama')
  const base=JSON.parse(decode(new Uint8Array(input).subarray(4)))
  const groups=[],pages=[],payload=[]
  let order=0
  async function split(side,items){
    if(!items.length)return
    const box=union(items)
    if(items.length>pageShapes){
      const axis=box[2]-box[0]>=box[3]-box[1]?0:1
      const center=item=>item.box[axis]+item.box[axis+2]
      items.sort((a,b)=>center(a)-center(b))
      const half=items.length>>1
      await split(side,items.slice(0,half))
      await split(side,items.slice(half))
      return
    }
    const raw=encode(JSON.stringify(items.map(item=>item.row)))
    const bytes=await compact(raw)
    pages.push([side,...box,bytes.length,raw.length,crc(bytes)])
    payload.push(bytes)
  }
  for(const side of [6,8]){
    const items=[]
    for(const [clock,offset,path,shapes] of base[side]){
      const group=[clock,offset,path],id=groups.push([side,...group])-1
      for(const shape of shapes)items.push({box:bounds(group,shape),row:[id,order++,shape]})
    }
    base[side]=[]
    await split(side,items)
  }
  const raw=encode(JSON.stringify([base,groups,pages])),directory=await compact(raw)
  const size=payload.reduce((n,b)=>n+b.length,headerSize+directory.length)
  check(size<=maximum&&raw.length<=3*MiB)
  const result=new Uint8Array(size),v=view(result)
  result.set(encode('PI01'))
  for(const [i,n] of [directory.length,raw.length,crc(directory)].entries())v.setUint32(4+4*i,n,true)
  let cursor=headerSize
  for(const part of [directory,...payload]){result.set(part,cursor);cursor+=part.length}
  return result
}

async function unpack(data,size,sum){
  check(crc(data)===sum,'Damaged panorama section')
  const bytes=await decodeSection(data,size)
  check(bytes.length===size,'Wrong panorama section size')
  const source=decode(bytes),value=JSON.parse(source)
  check(JSON.stringify(value)===source,'Noncanonical panorama section')
  return value
}
function validate(base,groups,pages,offset,length){
  check(list(base,9)&&list(base[6],0)&&list(base[8],0)&&Array.isArray(groups)&&groups.length<=2048)
  const probe=base.slice()
  probe[6]=[];probe[8]=[]
  for(const g of groups){
    check(list(g,4)&&(g[0]===6||g[0]===8))
    probe[g[0]].push([...g.slice(1),[[0,0,0,0,1,1]]])
  }
  openPanorama(program(probe)).close()
  check(Array.isArray(pages)&&pages.length<=4096)
  let total=0
  const entries=pages.map(row=>{
    check(list(row,8))
    const [side,x,y,r,b,n,size,sum]=row
    check((side===6||side===8)&&[x,y,r,b].every(v=>integer(v,-8000000,8000000))&&
      x<=r&&y<=b&&integer(n,1,512*1024)&&integer(size,n,512*1024)&&integer(sum,0,0xffffffff))
    total+=size
    const start=offset
    offset+=n
    return {side,x,y,r,b,n,size,sum,start}
  })
  check(offset===length&&total<=maximum)
  return entries
}

function intersects(page,v,mirror){
  const {x,y,width:w,height:h}=v
  const hit=(top,bottom,margin)=>page.r>x-margin&&page.x<x+w+margin&&page.b>top&&page.y<bottom
  if(hit(y,y+h,0))return true
  if(page.side===8||!mirror||y+h<=mirror[0])return false
  const [line,,amplitude]=mirror
  return hit(2*line-y-h,2*line-Math.max(line,y),Math.ceil(amplitude*1.5))
}

// Consecutive pages are neighbours in the compiler's spatial partition.
// Both the publisher and the reader derive identical file boundaries.
function filesFor(entries,count){
  check(integer(count,1,64),'Invalid pages per file')
  const files=[]
  for(const p of entries){
    let file=files.at(-1)
    if(!file||file.pages.length===count||file.n+p.n>512*1024){
      file={start:p.start,n:0,pages:[]}
      files.push(file)
    }
    file.n+=p.n
    file.pages.push(p)
  }
  return files
}

export async function openRegions({length,read,separate=false,groupPages=1},{maxReadBytes=maximum,maxDecodedBytes=maximum,maxCacheBytes=MiB,concurrency=1}={}){
  check(integer(concurrency,1,8)&&typeof read==='function'&&integer(length,headerSize,maximum+2064)&&integer(maxReadBytes,headerSize,maximum)&&
    integer(maxDecodedBytes,1,maximum)&&integer(maxCacheBytes,0,maximum))
  async function fetchAt(start,n,signal){
    signal?.throwIfAborted()
    const data=await read(start,n,signal)
    signal?.throwIfAborted()
    check(data instanceof Uint8Array&&data.length===n,'Short or oversized panorama read')
    return new Uint8Array(data)
  }
  let head=await fetchAt(0,headerSize),prefix=0,logical=length,coverage=null
  if(decode(head.subarray(0,4))==='PS01'){
    const count=view(head).getUint32(4,true)
    logical=view(head).getUint32(8,true)
    prefix=16+count*16
    check(integer(count,1,128)&&integer(logical,16,maximum)&&prefix+16<=Math.min(length,maxReadBytes),'Invalid PS01 header')
    const table=await fetchAt(16,count*16)
    check(crc(table)===view(head).getUint32(12,true),'Damaged PS01 coverage')
    const words=view(table)
    coverage=Object.freeze(Array.from({length:count},(_,i)=>Object.freeze({
      x:words.getUint32(i*16,true),y:words.getUint32(i*16+4,true),
      width:words.getUint32(i*16+8,true),height:words.getUint32(i*16+12,true)})))
    head=await fetchAt(prefix,16)
  }
  check(logical<=maximum)
  check(decode(head.subarray(0,4))==='PI01')
  const [n,size,sum]=[4,8,12].map(i=>view(head).getUint32(i,true))
  const initial=prefix+headerSize+n
  check(integer(size,n,3*MiB)&&n>0&&initial<=length&&initial<=maxReadBytes&&size<=maxDecodedBytes,'Directory budget exceeded')
  const directory=await fetchAt(prefix+headerSize,n)
  const index=await unpack(directory,size,sum)
  check(list(index,3))
  const [base,groups,pages]=index
  let entries=validate(base,groups,pages,16+n,logical)
  if(coverage){
    for(const c of coverage)check(c.width&&c.height&&c.x+c.width<=base[1]&&c.y+c.height<=base[2],'Invalid PS01 rectangle')
    let cursor=initial
    entries=entries.filter(p=>coverage.some(c=>intersects(p,c,base[7])))
    for(const p of entries){p.start=cursor;cursor+=p.n}
    check(cursor===length,'Invalid PS01 page lengths')
  }
  const codec=requestCodec({id:0,size:0,width:base[1],height:base[2],clocks:base[4].map(c=>c[0])},crc)
  const files=filesFor(entries,groupPages),cache=new Map()
  const fileOf=new Map()
  for(const file of files)for(const p of file.pages)fileOf.set(p,file)
  let cached=0,busy=null
  function plan({x,y,width,height}={}){
    check(integer(x,0,base[1]-1)&&integer(y,0,base[2]-1)&&integer(width,1,base[1]-x)&&integer(height,1,base[2]-y),'Invalid region')
    const viewport={x,y,width,height}
    if(coverage&&!coversUnion(coverage,viewport))throw missingView()
    const selected=entries.filter(p=>intersects(p,viewport,base[7]))
    let bytes=0,expanded=0
    for(const p of selected){bytes+=p.n;expanded+=p.size}
    check(bytes<=maxReadBytes&&expanded<=maxDecodedBytes,'Region budget exceeded')
    return {viewport,selected,bytes,expanded}
  }
  // Keep compressed files as the cache unit. Never retain a small view
  // into a larger transfer buffer. Only requested pages get decompressed.
  // Bound active reads even if a cancelled provider ignores its signal.
  const queue=new Set()
  let active=0
  function pump(){
    while(active<concurrency&&queue.size){
      const start=queue.values().next().value
      queue.delete(start)
      start()
    }
  }
  function acquire(signal){
    return new Promise((resolve,reject)=>{
      function cancel(){queue.delete(start);reject(signal.reason)}
      function start(){
        active++
        signal.removeEventListener('abort',cancel)
        resolve()
      }
      signal.throwIfAborted()
      signal.addEventListener('abort',cancel,{once:true})
      queue.add(start)
      pump()
    })
  }
  async function gather(selected,signal){
    const hits=new Map(),ranges=[]
    let transferred=0
    for(const file of new Set(selected.map(p=>fileOf.get(p)))){
      if(cache.has(file)){hits.set(file,cache.get(file));continue}
      const tail=ranges.at(-1)
      if(!separate&&tail&&tail.start+tail.n===file.start&&tail.n+file.n<=512*1024){
        tail.n+=file.n
        tail.files.push(file)
      }else ranges.push({start:file.start,n:file.n,files:[file]})
      transferred+=file.n
    }
    check(transferred<=maxReadBytes,'Transfer budget exceeded')
    const batch=new AbortController()
    const stop=()=>batch.abort(signal.reason)
    signal?.addEventListener('abort',stop,{once:true})
    let next=0
    async function worker(){
      while(next<ranges.length){
        const range=ranges[next++]
        await acquire(batch.signal)
        try{
          const data=await fetchAt(range.start,range.n,batch.signal)
          for(const file of range.files){
            const offset=file.start-range.start
            const part=data.slice(offset,offset+file.n)
            for(const p of file.pages){
              const at=p.start-file.start
              check(crc(part.subarray(at,at+p.n))===p.sum,'Damaged panorama section')
            }
            hits.set(file,part)
          }
        }catch(error){
          batch.abort(error)
          throw error
        }finally{active--;pump()}
      }
    }
    try{
      await Promise.all(Array.from({length:Math.min(concurrency,ranges.length)},worker))
    }finally{signal?.removeEventListener('abort',stop)}
    return {hits,reads:ranges.length,transferred}
  }
  function retain(hits){
    for(const [file,data] of [...hits].sort(([a],[b])=>a.start-b.start))if(data.length<=maxCacheBytes){
      if(cache.delete(file))cached-=data.length
      while(cached+data.length>maxCacheBytes){
        const first=cache.keys().next().value
        cached-=cache.get(first).length;cache.delete(first)
      }
      cache.set(file,data);cached+=data.length
    }
  }
  async function region(request,limits={},{signal,portable=false,extent}={}){
    signal?.throwIfAborted()
    check(!busy||busy.signal?.aborted,'Region load in progress')
    const job=busy={signal}
    try{
      const snapshot=codec.restore(codec.save(request))
      const {viewport,selected,bytes,expanded}=plan(extent??snapshot.viewport)
      check(contains(viewport,snapshot.viewport),'Request outside selected region')
      check(snapshot.outputWidth*snapshot.outputHeight<=(limits.maxPixels??3440*1440),'Output budget exceeded')
      const rows=groups.map(()=>[]),seen=new Set()
      const {hits,reads,transferred}=await gather(selected,signal)
      for(const p of selected){
        signal?.throwIfAborted()
        const file=fileOf.get(p),at=p.start-file.start
        const data=hits.get(file).subarray(at,at+p.n)
        const items=await unpack(data,p.size,p.sum)
        check(Array.isArray(items)&&integer(items.length,1,256))
        const boxes=[]
        for(const row of items){
          check(list(row,3))
          const [id,order,shape]=row
          check(integer(id,0,groups.length-1)&&groups[id][0]===p.side&&integer(order,0,19999)&&!seen.has(order)&&
            Array.isArray(shape)&&integer(shape.length,6,130)&&shape.every(Number.isSafeInteger))
          seen.add(order)
          boxes.push({box:bounds(groups[id].slice(1),shape)})
          rows[id].push([order,shape])
        }
        check(union(boxes).every((v,i)=>v===[p.x,p.y,p.r,p.b][i]),'Incorrect panorama bounds')
      }
      signal?.throwIfAborted()
      const result=base.slice()
      result[6]=[];result[8]=[]
      for(const [id,items] of rows.entries())if(items.length){
        const [side,...transform]=groups[id]
        result[side].push([...transform,items.sort((a,b)=>a[0]-b[0]).map(pair=>pair[1])])
      }
      let media=program(result)
      if(portable){
        const body=new Uint8Array(media.length+20)
        body.set(encode('PV01'))
        const v=view(body)
        for(const [i,key] of ['x','y','width','height'].entries())v.setUint32(4+i*4,viewport[key],true)
        body.set(media,20)
        media=await packMedia(body)
      }
      const scene=await openEdition(media,{limits})
      try{
        signal?.throwIfAborted()
        const record=scene.save(snapshot)
        scene.preflightPlayback(scene.restore(record))
        retain(hits)
        return {media,record,viewport,stats:{pages:selected.length,bytes,expanded,reads,transferred,cached}}
      }finally{scene.close()}
    }finally{if(busy===job)busy=null}
  }
  // The writer and the authoring estimate share page selection and
  // ordering. Inspecting the directory never touches page data or LRU state.
  function layout(rectangles){
    check(Array.isArray(rectangles)&&integer(rectangles.length,1,128),'Invalid archive request')
    const wanted=new Set(),boxes=rectangles.map(rect=>{
      const {viewport,selected}=plan(rect)
      for(const p of selected)wanted.add(p)
      return viewport
    })
    const pages=entries.filter(p=>wanted.has(p))
    const offset=16+boxes.length*16
    const total=offset+16+directory.length+pages.reduce((n,p)=>n+p.n,0)
    return {pages,boxes,offset,total}
  }
  function planArchive(rectangles){
    const {pages,boxes,offset,total}=layout(rectangles)
    const costs=boxes.map(()=>({pages:0,addedBytes:16,exclusiveBytes:16,reflectionBytes:0}))
    const pending=new Set()
    let expanded=0,sharedBytes=0,reflectionBytes=0
    for(const p of pages){
      let first=-1,count=0,direct=false
      expanded+=p.size
      const file=fileOf.get(p)
      if(!cache.has(file))pending.add(file)
      for(const [i,v] of boxes.entries()){
        if(!intersects(p,v,base[7]))continue
        if(first<0)first=i
        count++
        costs[i].pages++
        if(intersects(p,v,null))direct=true
        else costs[i].reflectionBytes+=p.n
      }
      costs[first].addedBytes+=p.n
      if(count===1)costs[first].exclusiveBytes+=p.n
      else sharedBytes+=p.n
      if(!direct)reflectionBytes+=p.n
    }
    const transferBytes=[...pending].reduce((n,f)=>n+f.n,0)
    return {bytes:total,headerBytes:offset+16+directory.length,pages:pages.length,
      expanded,sharedBytes,reflectionBytes,transferBytes,withinReadBudget:transferBytes<=maxReadBytes,costs}
  }
  async function archive(rectangles,{signal,maxBytes=maximum+2064}={}){
    signal?.throwIfAborted()
    check(!busy||busy.signal?.aborted,'Region load in progress')
    check(integer(maxBytes,1,Number.MAX_SAFE_INTEGER),'Invalid archive budget')
    const {pages,boxes,offset,total}=layout(rectangles)
    check(total<=maxBytes,'Archive budget exceeded')
    const job=busy={signal}
    try{
      const {hits}=await gather(pages,signal)
      signal?.throwIfAborted()
      const output=new Uint8Array(total),v=view(output)
      output.set(encode('PS01'))
      v.setUint32(4,boxes.length,true)
      v.setUint32(8,logical,true)
      for(const [i,box] of boxes.entries())
        for(const [j,key] of ['x','y','width','height'].entries())v.setUint32(16+i*16+j*4,box[key],true)
      v.setUint32(12,crc(output.subarray(16,offset)),true)
      output.set(head,offset)
      output.set(directory,offset+16)
      let cursor=offset+16+directory.length
      for(const p of pages){
        const file=fileOf.get(p),start=p.start-file.start
        output.set(hits.get(file).subarray(start,start+p.n),cursor)
        cursor+=p.n
      }
      retain(hits)
      return output
    }finally{if(busy===job)busy=null}
  }
  return Object.freeze({width:base[1],height:base[2],initial,pages:entries.length,region,archive,planArchive,coverage,
    clear(){check(!busy,'Region load in progress');cache.clear();cached=0}})
}

// Host adapter for a range-capable static origin. Never accept a silent
// full-file fallback, content coding, or more bytes than were requested.
export function rangeSource(length,request){
  check(integer(length,headerSize,maximum+2064)&&typeof request==='function')
  return {length,async read(start,n,signal){
    check(integer(start,0,length-1)&&integer(n,1,length-start))
    const end=start+n-1,response=await request('bytes='+start+'-'+end,signal)
    const body=response.body?.getReader()
    check(body,'Missing range body')
    try{
      const h=response.headers
      check(response.status===206&&h.get('content-range')==='bytes '+start+'-'+end+'/'+length&&
        (!h.has('content-length')||h.get('content-length')===String(n))&&
        (!h.has('content-encoding')||h.get('content-encoding')==='identity'),'Invalid range response')
      const data=new Uint8Array(n)
      let at=0
      for(;;){
        const {value,done}=await body.read()
        if(done)break
        check(value instanceof Uint8Array&&value.length<=n-at,'Oversized range response')
        data.set(value,at)
        at+=value.length
      }
      check(at===n,'Truncated range response')
      return data
    }finally{await body.cancel().catch(()=>{})}
  }}
}

// Static hosts can serve the identical directory and pages as whole files.
// Names are generated locally from checked byte offsets, never supplied URLs.
export async function splitRegions(input,{groupPages=1}={}){
  check(input instanceof Uint8Array&&integer(input.length,16,maximum))
  const bytes=new Uint8Array(input),files=new Map()
  const n=view(bytes).getUint32(4,true)
  check(decode(bytes.subarray(0,4))==='PI01'&&n>0&&n+16<=bytes.length)
  const size=view(bytes).getUint32(8,true)
  check(integer(size,n,3*MiB))
  const index=await unpack(bytes.subarray(16,16+n),size,view(bytes).getUint32(12,true))
  check(list(index,3))
  for(const file of filesFor(validate(...index,16+n,bytes.length),groupPages))
    files.set(file.start+'.bin',bytes.subarray(file.start,file.start+file.n))
  const extra=groupPages===1?0:8
  const directory=new Uint8Array(extra+20+n)
  if(extra){
    directory.set(encode('PG01'))
    view(directory).setUint32(4,groupPages,true)
  }
  view(directory).setUint32(extra,bytes.length,true)
  directory.set(bytes.subarray(0,n+16),extra+4)
  files.set('index.bin',directory)
  return files
}

export async function openStaticRegions(request,options={}){
  async function file(name,limit,signal){
    const response=await request(name,signal)
    const reader=response.body?.getReader()
    check(reader,'Missing static section')
    try{
      check(response.status===200,'Invalid static response')
      const chunks=[]
      let size=0
      for(;;){
        const {done,value}=await reader.read()
        if(done)break
        check(value instanceof Uint8Array&&(size+=value.length)<=limit,'Oversized static section')
        if(value.length)chunks.push(value)
      }
      const bytes=new Uint8Array(size)
      let at=0
      for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
      return bytes
    }finally{await reader.cancel().catch(()=>{})}
  }
  const cap=options.maxReadBytes??maximum
  check(integer(cap,16,maximum))
  const header=await file('index.bin',12+Math.min(cap,16+3*MiB),options.signal)
  options.signal?.throwIfAborted()
  const grouped=header.length>=28&&view(header).getUint32(0,true)===0x31304750
  const groupPages=grouped?view(header).getUint32(4,true):1
  const directory=header.subarray(grouped?8:0)
  check(directory.length>=20&&directory.length===20+view(directory).getUint32(8,true),'Invalid static directory')
  return openRegions({length:view(directory).getUint32(0,true),separate:true,groupPages,read(start,n,signal){
    return start<directory.length-4?directory.subarray(4+start,4+start+n):file(start+'.bin',n,signal)
  }},{concurrency:4,...options})
}

// Build every member from the same opened index. Do not retain the provider
// in the result. A disconnected collection must never need the original.
export async function collectRegions(book,views,{maxBytes=64*MiB,limits={},signal}={}){
  check(typeof book?.region==='function'&&Array.isArray(views)&&integer(views.length,1,128),'Expected a region reader and 1–128 views')
  check(integer(maxBytes,1,Number.MAX_SAFE_INTEGER),'Invalid collection budget')
  const keys=new Set()
  const pending=views.map(({key,request})=>{
    check(typeof key==='string'&&key.isWellFormed()&&key.length&&key.length<=128&&!keys.has(key),'Invalid region key')
    keys.add(key)
    return {key,request:structuredClone(request)}
  })
  const result=[]
  for(const {key,request} of pending){
    signal?.throwIfAborted()
    const {media:src,record:view}=await book.region(request,limits,{signal,portable:true})
    maxBytes-=src.length+view.length
    check(maxBytes>=0,'Region collection budget exceeded')
    result.push({key,src,view})
  }
  return result
}
