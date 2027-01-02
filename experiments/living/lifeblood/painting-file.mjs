// Finished paintings in the browser: compile, open, recolour, retime and crop.
// LFB1 and LFD1 go to the verified Blood reader. LFB2 is the same layout with
// span addresses on the painting's own width, which that reader cannot index.
// Here its spans are checked once, then drawn by the Blood span painter while
// Lifeblood still chooses every pose and event.
import {openProgram,openTimeline} from './program.mjs'
import {bakePainting,paintingBakeWork,MAX_BAKE_PIXELS} from './painting.mjs'
import {driversFor} from '../drivers.mjs'
import {validate} from '../validate.mjs'

export const LFB1=0x3142464c,LFB2=0x3242464c,LFD1=0x3144464c
const PLATE=[1720,720],EDGE=4096,AREA=4194304,BYTES=33554432,CELLS=64_000_000
const need=(ok,message)=>{if(!ok)throw Error(message)}

export async function unpackPainting(blob){
  need(blob.size<=BYTES+65536,'This file is larger than any painting (32 MiB).')
  const head=new Uint8Array(await blob.slice(0,2).arrayBuffer())
  let stream=blob.stream()
  if(head[0]===31&&head[1]===139)stream=stream.pipeThrough(new DecompressionStream('gzip'))
  const reader=stream.getReader(),chunks=[]
  let size=0
  for(;;){
    let part
    try{part=await reader.read()}
    catch{throw Error('This file is damaged or incomplete.')}
    if(part.done)break
    size+=part.value.length
    if(size>BYTES){await reader.cancel();throw Error('This painting exceeds 32 MiB once opened.')}
    chunks.push(part.value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}
export async function gzipPainting(bytes){
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
export function magicOf(bytes){
  return bytes.length>=4?new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0,true):0
}
const wordsOf=bytes=>new Uint32Array(bytes.slice().buffer)

const gcd=(a,b)=>{while(b)[a,b]=[b,a%b];return a}
// The native compiler's clock words. Keep the arithmetic exact.
function clockWords({id,seconds,offset},hz){
  const [a,b]=seconds.map(BigInt),[n,m]=offset.map(BigInt),rate=BigInt(hz)
  need(a>0n&&b>0n&&n>=0n&&n<m,'Clock '+id+' needs a positive loop length and a start below one turn.')
  const g=gcd(a*rate,b),base=a*rate/g,d=gcd(n,m),y=m/d
  const modulus=base*(y/gcd(y,base))
  need(modulus<=0xffffffffn,'Clock '+id+' has a loop too long to keep exact at '+hz+' Hz.')
  return [modulus,b/g%base*(modulus/base),n/d*(modulus/y)].map(Number)
}

/** Compile an editable v2 scene to the bytes `phasepaint --compile HZ` writes, before gzip. */
export function compileProgram(scene,{drivers=driversFor(scene),hz=144,cache}={}){
  validate(scene)
  need(scene.version===2,'Only version 2 scenes can be exported as a painting.')
  need(Number.isInteger(hz)&&hz>=1&&hz<=1000,'The sample rate must be 1 to 1000 Hz.')
  const {width,height}=scene,ground=scene.layers[0]
  need(ground?.kind==='plate'&&ground.rect[2]===width&&ground.rect[3]===height,
    'The first layer must be a plate covering the canvas.')
  need(drivers.length===scene.clocks.length,'Every clock needs one loop length.')
  need(paintingBakeWork(scene)<=MAX_BAKE_PIXELS,'This painting has too many poses for its size to export here. Save a bundle and compile it with Phasepaint Player.')
  const baked=bakePainting(scene,cache)
  need(baked,'This painting exceeds 32 MiB once compiled.')
  const wide=width>PLATE[0]||height>PLATE[1],stride=wide?width:PLATE[0]
  const head=[wide?LFB2:LFB1,width,height,hz,scene.clocks.length,baked.length,scene.events.length,baked[0].ink]
  for(const {id} of scene.clocks){
    const driver=drivers.find(d=>d.id===id)
    need(driver,'Clock '+id+' has no loop length.')
    head.push(...clockWords(driver,hz))
  }
  for(const {id,clock,start,end} of scene.events){
    const text=Array(48).fill(0)
    for(let i=0;i<id.length;i++)text[i]=id.charCodeAt(i)
    head.push(scene.clocks.findIndex(c=>c.id===clock),...start,...end,id.length,...text)
  }
  return assemble(head,baked.map(layer=>({...layer,clock:layer.clock<0?64:layer.clock,
    poses:layer.ends.map((end,i)=>splitRows(layer.runs,2*(layer.ends[i-1]??0),2*end,width,stride))})))
}
// Baked runs may continue across rows. A program keeps every span on one row.
function splitRows(runs,from,to,width,stride){
  const out=[]
  for(let i=from;i<to;i+=2)for(let a=runs[i];a<runs[i+1];){
    const y=Math.floor(a/width),b=Math.min(runs[i+1],(y+1)*width)
    out.push(y*stride+a-y*width,y*stride+b-y*width)
    a=b
  }
  return out
}
function assemble(head,layers){
  const size=head.length+layers.reduce((n,l)=>n+4+l.poses.length+l.poses.reduce((m,p)=>m+p.length,0),0)
  need(size*4<=BYTES,'This painting exceeds 32 MiB once compiled.')
  const words=new Uint32Array(size)
  words.set(head)
  let at=head.length,cells=0
  for(const {ink,clock,poses} of layers){
    words.set([ink,clock,poses.length],at)
    let index=at+3
    at=index+poses.length+1
    words[index++]=at
    for(const spans of poses){
      words.set(spans,at)
      for(let i=0;i<spans.length;i+=2)cells+=spans[i+1]-spans[i]
      at+=spans.length
      words[index++]=at
    }
  }
  need(cells<=CELLS,'This painting paints over 64 million cells across its poses.')
  return new Uint8Array(words.buffer)
}

// The same acceptance rules as life_index_on, apart from the clock and event
// records, which the Blood index checks inside the timing program below.
function readLayers(words){
  const [magic,width,height,,clocks,count,events,fill]=words
  const stride=magic===LFB2?width:PLATE[0]
  const bad='This painting file is damaged.'
  need(words.length>=8&&(magic===LFB2?width<=EDGE&&height<=EDGE&&width*height<=AREA:width<=PLATE[0]&&height<=PLATE[1]),bad)
  need(width>0&&height>0&&clocks<=64&&events<=64&&count>0&&count<=64&&fill>>>24===255,bad)
  let at=8+3*clocks+54*events,cells=0
  const layers=[]
  for(let layer=0;layer<count;layer++){
    need(at+5<=words.length&&words[at]>>>24===255,bad)
    const start=at,clock=words[at+1],poses=words[at+2],base=at+3
    need(poses>0&&poses<=4096&&(clock<clocks||(clock===64&&poses===1)),bad)
    at=base+poses+1
    need(at<=words.length&&words[base]===at,bad)
    for(let p=1;p<=poses;p++){
      const end=words[base+p]
      need(end>=at&&end<=words.length&&(end-at)%2===0,bad)
      for(let last=0;at<end;at+=2){
        const a=words[at],b=words[at+1],row=Math.floor(a/stride)
        need(a>=last&&b>a&&row<height&&b<=row*stride+width,bad)
        last=b
        cells+=b-a
      }
      need(cells<=CELLS,bad)
    }
    layers.push({at:start,ink:words[start],clock,poses,base})
  }
  need(at===words.length,bad)
  return {width,height,stride,clocks,events,fill,layers}
}

async function openLarge(wasm,bytes){
  const words=wordsOf(bytes),{width,height,clocks,events,fill,layers}=readLayers(words)
  // Timing reads the same clocks, events and pose counts from an LFB1 program
  // without paint. Its size is never used to draw.
  const head=Array.from(words.subarray(0,8+3*clocks+54*events))
  head[0]=LFB1;head[1]=head[2]=1
  const timeline=await openTimeline(wasm,assemble(head,layers.map(l=>({ink:l.ink,clock:l.clock,poses:Array(l.poses).fill([])}))))
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors?.()
  const area=width*height,poses=layers.reduce((n,l)=>n+l.poses,0)
  const spanWords=layers.reduce((n,l)=>n+words[l.base+l.poses]-words[l.base],0)
  const total=area+4*layers.length+poses+1+spanWords+2+2*clocks
  let cursor=e.memory.grow(Math.ceil(total/16384))*65536
  const take=n=>{const view=new Uint32Array(e.memory.buffer,cursor,n);cursor+=4*n;return view}
  const pixels=take(area),headers=take(4*layers.length),index=take(poses+1),spans=take(spanWords),input=take(2+2*clocks)
  let pose=0,filled=0
  layers.forEach((l,i)=>{
    headers.set([l.ink,pose,l.poses,l.clock===64?0:1+l.clock],4*i)
    const first=words[l.base]
    for(let p=0;p<l.poses;p++)index[pose++]=(filled+words[l.base+p]-first)/2
    spans.set(words.subarray(first,words[l.base+l.poses]),filled)
    filled+=words[l.base+l.poses]-first
    index[pose]=filled/2
  })
  input[1]=1
  const palette=Object.freeze([fill,...layers.map(l=>l.ink)])
  const rgba=new Uint8ClampedArray(4*area),out=new Uint32Array(rgba.buffer)
  function drawPhases(ratios,inks=palette){
    need(Array.isArray(ratios)&&ratios.length===clocks,'Expected '+clocks+' phase pairs in clock order')
    need(Array.isArray(inks)&&inks.length===palette.length&&inks.every(c=>Number.isInteger(c)&&c>=0xff000000&&c<=0xffffffff),
      'Expected one opaque ink per palette entry')
    ratios.forEach(([n,d],i)=>{
      n=BigInt(n);d=BigInt(d)
      need(d>0n,'Clock '+i+' denominator must be positive')
      n=(n%d+d)%d
      if(d>0xffffffffn){const g=gcd(n,d);n/=g;d/=g}
      need(d<=0xffffffffn,'Clock '+i+' denominator exceeds u32 after reduction')
      input[2*i+2]=Number(n);input[2*i+3]=Number(d)
    })
    layers.forEach((_,i)=>{headers[4*i]=inks[i+1]})
    need(e.paint(pixels.byteOffset,area,headers.byteOffset,headers.length,index.byteOffset,index.length,
      spans.byteOffset,spans.length,input.byteOffset,input.length,0),'Drawing failed')
    out.set(pixels)
    // Opaque paint is never zero, so zero marks the background.
    for(let i=0;i<area;i++)if(!out[i])out[i]=inks[0]
    return rgba
  }
  return Object.freeze({...timeline,width,height,palette,drawPhases,
    draw:t=>drawPhases(timeline.phasesAt(t)),copyProgram:()=>bytes.slice()})
}

/** Open decoded painting bytes of any span format with one interface. */
export async function openPaintingFile(wasm,bytes){
  const magic=magicOf(bytes)
  if(magic===LFB2){
    need(bytes.length%4===0&&bytes.length<=BYTES,'This painting file is damaged.')
    return openLarge(wasm,bytes)
  }
  if(magic===0x31504651||magic===0x32504651)
    throw Error('This is an older palette painting (QFP). Open it in Phasepaint Player.')
  if(magic!==LFB1&&magic!==LFD1)throw Error(bytes[0]===123?
    'This is an editable scene, not a finished painting. Open it in the Scene editor.':
    'This is not a Phasepaint painting.')
  try{return await openProgram(wasm,bytes)}
  catch(e){throw e.code?e:Error('This painting file is damaged.',{cause:e})}
}

/** Replace inks (0xAABBGGRR, background first) and clock speeds, and crop, without touching paint order or timing exactness. */
export function remixProgram(bytes,{inks,speeds,crop}={}){
  const words=wordsOf(bytes),program=readLayers(words)
  const {stride,clocks,events,layers}=program
  let {width,height}=program
  const colours=inks??[program.fill,...layers.map(l=>l.ink)]
  need(colours.length===layers.length+1&&colours.every(c=>c>>>24===255),'Expected one opaque ink per layer and the background.')
  const head=Array.from(words.subarray(0,8+3*clocks+54*events))
  head[7]=colours[0]
  if(speeds){
    need(speeds.length===clocks,'Expected one speed per clock.')
    speeds.forEach(([p,q],i)=>{
      need(Number.isInteger(p)&&Number.isInteger(q)&&p>=0&&q>0,'Speeds must be simple fractions.')
      let [d,step,offset]=head.slice(8+3*i,11+3*i).map(BigInt)
      step=step*BigInt(p)%(d*BigInt(q));d*=BigInt(q);offset*=BigInt(q)
      const g=gcd(gcd(d,step),offset)
      need(d/g<=0xffffffffn,'This clock is too slow to keep exact.')
      head.splice(8+3*i,3,Number(d/g),Number(step/g),Number(offset/g))
    })
  }
  const {x=0,y=0,w=width,h=height}=crop??{}
  need([x,y,w,h].every(Number.isInteger)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height,'The frame must stay inside the painting.')
  const wide=w>PLATE[0]||h>PLATE[1],pitch=wide?w:PLATE[0]
  head[0]=wide?LFB2:LFB1;head[1]=w;head[2]=h
  return assemble(head,layers.map((l,i)=>({ink:colours[i+1],clock:l.clock,
    poses:Array.from({length:l.poses},(_,p)=>{
      const spans=[]
      for(let j=words[l.base+p];j<words[l.base+p+1];j+=2){
        const row=Math.floor(words[j]/stride)-y
        if(row<0||row>=h)continue
        const origin=(row+y)*stride+x
        const a=Math.max(0,words[j]-origin),b=Math.min(w,words[j+1]-origin)
        if(a<b)spans.push(row*pitch+a,row*pitch+b)
      }
      return spans
    })})))
}
