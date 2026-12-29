// Fixed 3×3 UHD edition. Aggregate decoded assets are charged once, before
// any tile is opened. CRCs detect accidental mixing, not malicious authors.
export const bytes=128, ceiling=192*1024*1024
const table=Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0)
  return i
})
export function crc(data){
  let x=-1
  for(let i=0;i<data.length;i++)x=table[(x^data[i])&255]^(x>>>8)
  return (x^-1)>>>0
}
export function edition(wire,budget=ceiling){
  if(!(wire instanceof Uint8Array)||wire.byteLength!==bytes)throw Error('Invalid PT01 size')
  const view=new DataView(wire.buffer,wire.byteOffset,bytes)
  const w=i=>view.getUint32(i*4,true)
  if(w(0)!==0x31305450||w(1)>1||(!w(1)&&(w(2)||w(3)))||crc(wire.subarray(0,124))!==w(31))
    throw Error('Invalid PT01 header')
  let decoded=w(1)*3840*2160*4
  const tiles=Array.from({length:9},(_,i)=>{
    const size=w(4+3*i)
    if(size<32||size>33554432||size%4)throw Error('Invalid plate size')
    decoded+=size
    return Object.freeze({size,raw:w(5+3*i),packed:w(6+3*i)})
  })
  if(!Number.isSafeInteger(budget)||decoded>Math.min(ceiling,budget))throw Error('Decoded edition exceeds budget')
  return Object.freeze({decoded,ground:!!w(1),rgba:w(2),png:w(3),tiles:Object.freeze(tiles)})
}
export function manifest(raw,packed,ground,png){
  if(raw.length!==9||packed.length!==9||!!ground!==!!png||ground&&ground.length!==3840*2160*4)
    throw Error('Incomplete print')
  const data=new Uint8Array(bytes),d=new DataView(data.buffer)
  const set=(i,v)=>d.setUint32(4*i,v,true)
  set(0,0x31305450)
  if(ground){set(1,1);set(2,crc(ground));set(3,crc(png))}
  for(let i=0;i<9;i++){
    set(4+3*i,raw[i].length);set(5+3*i,crc(raw[i]));set(6+3*i,crc(packed[i]))
  }
  set(31,crc(data.subarray(0,124)))
  edition(data)
  return data
}

// Reservation model for the bundled browser and native PT01 readers. A
// reservation covers sizeable live buffers, not JS heap, driver or OS RSS.
const MiB=1024**2,frame=3840*2160*4,plate=frame/9
const pages=n=>Math.ceil(n/65536)*65536
function plan(print,backend){
  const sizes=print.tiles.map(t=>t.size)
  const programs=sizes.reduce((a,b)=>a+b,0),largest=Math.max(...sizes)
  const ground=print.ground?frame:0
  let decoder,frames,temporary,linear=0
  if(backend==='native'){
    // Scene and renderer headers with inline indices fit in 4 KiB per pair.
    decoder=9*4096
    frames=2*frame // native renderer frames plus strided host output
    temporary=largest // load() frees the input after the scene copies it
  }else if(backend==='web'||backend==='gallery'||backend==='retained'||backend==='batch'){
    // The pinned Wasm starts at 17 pages, then grows for program + tables
    // and separately for the frame + optional retained ground. Count raw
    // media and inspect()'s snapshot in addition to the linear memory.
    const cells=backend==='retained'||backend==='batch'?160*90*4:0
    const staging=backend==='batch'?Math.floor(plate/4/4160)*4160:0
    linear=sizes.reduce((n,size)=>n+17*65536+
      pages(Math.ceil(size/8)*8+129*8+8+64*8)+pages(plate+(ground?plate:0)+cells+staging),0)
    const boxes=sizes.reduce((n,size)=>n+Math.min(64*4096*8,2*size),0)
    decoder=linear+programs+boxes+9*MiB+9*cells
    frames=(backend==='gallery'?3:2)*frame // output arrays, presentation and optional worker frame
    // One tile opens at a time. Input chunks, Blob and contiguous bytes
    // can overlap. Decoding also holds a private wire copy and gzip Blob.
    const tileScratch=3*36*MiB+largest+(ground?plate:0)
    const groundScratch=ground?Math.max(3*32*MiB,2*32*MiB+2*frame):0
    temporary=MiB+Math.max(tileScratch,groundScratch)
  }else throw RangeError('Unknown tile backend')
  const resident=programs+ground+decoder+frames
  return Object.freeze({backend,programs,ground,decoder,linear,frames,temporary,resident,peak:resident+temporary})
}

export function memoryPlan(wire,backend='web'){
  return plan(edition(wire),backend)
}

// Share this object between viewers in one host. Reserve synchronously before
// any asset I/O, even when two callers issue open() in one event-loop turn.
export function memoryPool(limit=1024*MiB){
  if(!Number.isSafeInteger(limit)||limit<1)throw RangeError('Invalid tile memory budget')
  let used=0,peak=0,active=0,opening=0
  return Object.freeze({
    get stats(){return {limit,used,peak,active,opening}},
    reserve(wire,backend='web'){
      const print=edition(wire),cost=plan(print,backend)
      if(cost.peak>limit-used)throw RangeError('Tile working memory exceeds shared budget')
      let charge=cost.peak,loading=true
      used+=charge
      peak=Math.max(peak,used)
      active++
      opening++
      return Object.freeze({print,cost,
        ready(){
          if(!charge)throw Error('Tile reservation closed')
          if(!loading)return
          loading=false
          opening--
          used-=cost.temporary
          charge=cost.resident
        },
        close(){
          if(!charge)return
          if(loading)opening--
          used-=charge
          charge=0
          active--
        }
      })
    }
  })
}
export const sharedMemory=memoryPool()

async function readGround(ctx,print,get,signal){
  const {width,height}=ctx.canvas
  const png=await get('ground.png',signal,32*1024*1024)
  const head=new DataView(png.buffer,png.byteOffset,png.byteLength)
  if(crc(png)!==print.png||head.getUint32(0)!==0x89504e47||head.getUint32(12)!==0x49484452||
     head.getUint32(16)!==width||head.getUint32(20)!==height)throw Error('Incorrect ground')
  const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}),{colorSpaceConversion:'none'})
  try{ctx.drawImage(bitmap,0,0)}finally{bitmap.close()}
  if(crc(ctx.getImageData(0,0,width,height).data)!==print.rgba)throw Error('Ground pixel mismatch')
}

// The host supplies the asset loader and SDK. Neither the print nor the
// budget manager selects executable code. Close also drops borrowed frames.
export async function openTiles(wire,{canvas,get,open,pool=sharedMemory,signal,scale=1,patches=false}){
  if(![1,4,8,16].includes(scale))throw Error('Incorrect plate scale')
  const w=1280/scale,h=720/scale
  signal?.throwIfAborted()
  const lease=pool.reserve(wire,patches==='batch'?'batch':patches?'retained':'web'),{print,cost}=lease
  const tiles=[]
  function close(){
    try{
      for(const tile of tiles)tile.renderer.close()
    }finally{
      tiles.length=0
      lease.close()
    }
  }
  try{
    if(canvas.width!==3*w||canvas.height!==3*h)throw Error('Incorrect tile canvas')
    if(canvas.hasAttribute&&print.ground!==canvas.hasAttribute('data-ground'))throw Error('Different print edition')
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:!canvas.hasAttribute})
    if(!ctx)throw Error('Canvas unavailable')
    if(print.ground)await readGround(ctx,print,get,signal)
    signal?.throwIfAborted()
    const life=await get('life.wasm',signal,1024*1024)
    // Limit peak decompression memory. One drawing turn presents all nine tiles.
    for(const [i,entry] of print.tiles.entries()){
      signal?.throwIfAborted()
      const data=await get(i+'.pp',signal,36*MiB)
      signal?.throwIfAborted()
      if(crc(data)!==entry.packed)throw Error('Mixed print at plate '+i)
      const ground=print.ground?ctx.getImageData(i%3*w,Math.floor(i/3)*h,w,h).data:undefined
      const scene=await open(data,{life,ground,patches,limits:{maxDecodedBytes:entry.size,maxWidth:w,maxHeight:h}})
      try{
        signal?.throwIfAborted()
        const {profile,width,height,hz,cost}=scene.info
        if(profile!=='layers'||width!==w||height!==h||hz!==60||cost.programBytes!==entry.size)
          throw Error('Incorrect plate '+i)
        tiles.push({renderer:await scene.createRenderer()})
      }finally{scene.close()}
    }
    signal?.throwIfAborted()
    lease.ready()
    return {ctx,tiles,cost,close,w,h}
  }catch(error){
    close()
    throw error
  }
}
