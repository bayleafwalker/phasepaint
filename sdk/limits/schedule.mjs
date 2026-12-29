// SPT1 is a sparse, held single-ink track. The host resolves a sample
// directly into a small, ordinary LFB1 layer consumed by the Blood renderer.
import {open} from '../core.mjs'
const MAGIC=0x31545053, MAX=(1n<<64n)-1n, MiB=1024**2
export class PoseLimit extends RangeError{}
const require=(ok,label)=>{if(!ok)throw RangeError('Invalid '+label)}
function time(t){
  if(Number.isSafeInteger(t))t=BigInt(t)
  require(typeof t==='bigint'&&t>=0n&&t<=MAX,'u64 sample')
  return t
}
function integer(v,min,max,label){
  require(Number.isSafeInteger(v)&&v>=min&&v<=max,label)
  return v
}
function policy({maxBytes=64*MiB,maxKeys=1048576,pageBytes=8*MiB,maxWrites=64000000,pageKeys=4096}){
  return {
    maxBytes:integer(maxBytes,44,64*MiB,'storage budget'),
    maxKeys:integer(maxKeys,1,1048576,'key budget'),
    pageBytes:integer(pageBytes,64,32*MiB,'page budget'),
    maxWrites:integer(maxWrites,1,64000000,'page write budget'),
    pageKeys:integer(pageKeys,1,4096,'page key budget')
  }
}
function header(width,height,hz,background,ink,count,limits){
  integer(width,1,1720,'width')
  integer(height,1,720,'height')
  integer(hz,1,1000,'rate')
  integer(background,0xff000000,0xffffffff,'background')
  integer(ink,0xff000000,0xffffffff,'ink')
  integer(count,1,limits.maxKeys,'key count')
}
export function encodeTrack({width,height,hz,background,ink},keys,options={}){
  const limits=policy(options)
  header(width,height,hz,background,ink,keys.length,limits)
  let length=32+keys.length*12
  for(const [,runs] of keys){
    length+=4*integer(runs.length,0,2*width*height,'pose length')
    require(length<=limits.maxBytes,'storage budget')
  }
  const bytes=new Uint8Array(length),v=new DataView(bytes.buffer)
  const write=(i,n)=>v.setUint32(4*i,integer(n,0,0xffffffff,'word'),true)
  ;[MAGIC,width,height,hz,background,ink,keys.length].forEach((n,i)=>write(i,n))
  let at=8+keys.length*3
  for(const [i,[t,spans]] of keys.entries()){
    v.setBigUint64(32+i*12,time(t),true)
    for(const n of spans)write(at++,n)
    write(10+i*3,at)
  }
  index(bytes,limits)
  return bytes
}
export function openTrack(input,options={}){
  const limits=policy(options)
  require(input instanceof Uint8Array&&input.byteLength<=limits.maxBytes,'storage budget')
  return index(new Uint8Array(input),limits)
}
function index(bytes,limits){
  require(bytes.length>=44&&bytes.length%4===0,'size')
  const view=new DataView(bytes.buffer)
  const u=i=>view.getUint32(i*4,true)
  const stamp=i=>view.getBigUint64(32+12*i,true)
  const [magic,width,height,hz,background,ink,count,reserved]=Array.from({length:8},(_,i)=>u(i))
  require(magic===MAGIC&&!reserved,'header')
  header(width,height,hz,background,ink,count,limits)
  const data=8+3*count, end=i=>i<0?data:u(10+3*i)
  require(data<=bytes.length/4&&end(count-1)===bytes.length/4,'directory')
  let pages=new Uint32Array(Math.min(32,count+1))
  function append(page,offset){
    if(page===pages.length){
      const expanded=new Uint32Array(Math.min(count+1,2*page))
      expanded.set(pages)
      pages=expanded
    }
    pages[page]=offset
  }
  let pageCount=1,used=60,work=0,largest=0,busiest=0,maxRuns=0
  for(let i=0;i<count;i++){
    require(i?stamp(i)>stamp(i-1):stamp(i)===0n,'key order')
    const lo=end(i-1),hi=end(i)
    require(lo<=hi&&hi<=bytes.length/4&&(hi-lo)%2===0,'pose extent')
    const size=4+4*(hi-lo)
    maxRuns=Math.max(maxRuns,size-4)
    if(60+size>limits.pageBytes)throw new PoseLimit('Invalid single pose bytes')
    let previous=0,writes=0
    for(let j=lo;j<hi;j+=2){
      const a=u(j),b=u(j+1),y=Math.floor(a/1720)
      require(a>=previous&&a<b&&y<height&&b<=1720*y+width,'span')
      previous=b
      writes+=b-a
    }
    if(writes>limits.maxWrites)throw new PoseLimit('Invalid single pose writes')
    if(i-pages[pageCount-1]>=limits.pageKeys||used+size>limits.pageBytes||work+writes>limits.maxWrites){
      append(pageCount++,i)
      used=60;work=0
    }
    used+=size;work+=writes
    largest=Math.max(largest,used);busiest=Math.max(busiest,work)
  }
  append(pageCount,count)
  function floorIndex(n,read,target){
    let lo=0,hi=n
    while(lo+1<hi){
      const mid=(lo+hi)>>>1
      if(read(mid)<=target)lo=mid
      else hi=mid
    }
    return lo
  }
  function locate(t){
    const index=floorIndex(count,stamp,time(t))
    const page=floorIndex(pageCount,i=>pages[i],index)
    return {index,page,slot:index-pages[page]}
  }
  function copyPose(key,dst){
    integer(key,0,count-1,'key')
    const start=4*end(key-1),stop=4*end(key)
    if(!(dst instanceof Uint8Array)||dst.length<stop-start)throw RangeError('pose destination')
    // Never hand the caller a mutable view of the validated track.
    Uint8Array.prototype.set.call(dst,bytes.subarray(start,stop))
    return stop-start
  }
  function pageSize(page){
    integer(page,0,pageCount-1,'page')
    const first=pages[page],last=pages[page+1]
    return (15+last-first+end(last-1)-end(first-1))*4
  }
  function program(page){
    integer(page,0,pageCount-1,'page')
    const first=pages[page],last=pages[page+1],n=last-first
    const a=end(first-1),b=end(last-1)
    const out=new Uint8Array((15+n+b-a)*4),w=new DataView(out.buffer)
    const words=[0x3142464c,width,height,hz,1,1,0,background,n,n===1?0:1,0,ink,0,n]
    words.forEach((value,i)=>w.setUint32(i*4,value,true))
    for(let i=0;i<=n;i++)w.setUint32(4*(14+i),15+n+end(first+i-1)-a,true)
    out.set(bytes.subarray(4*a,4*b),4*(15+n))
    return out
  }
  function renderer(life){
    let current=-1,active=null,busy=false,closed=false
    return {
      async draw(t,target){
        if(closed||busy)throw Error(closed?'closed':'busy')
        busy=true
        try{
          const {page,slot}=locate(t)
          if(current!==page){
            active?.close();active=null;current=-1
            const scene=await open(program(page),{life})
            try{active=await scene.createRenderer()}finally{scene.close()}
            if(closed){active.close();active=null;throw Error('closed')}
            current=page
          }
          return active.draw({sample:slot},target)
        }finally{busy=false}
      },
      close(){closed=true;active?.close();active=null}
    }
  }
  const info=Object.freeze({width,height,hz,count,pages:pageCount,largestPageBytes:largest,
    busiestPageWrites:busiest,storageBytes:bytes.length,indexBytes:pages.byteLength})
  return Object.freeze({info,ink,maxRuns,copyPose,locate,pageSize,program,renderer,nextChange(t){
    const i=locate(t).index+1
    return i<count?stamp(i):null
  }})
}
