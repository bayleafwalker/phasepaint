// Finished paintings in the browser: compile, open, recolour, retime and crop.
// LFB1 and LFD1 go to the verified Blood reader, LFB2, LFD2 and LFC1 to large.mjs.
import {openProgram} from './program.mjs'
import {openLarge,readLayers,viewPainter,expandDelta,assemble,wordsOf,need,gcd,LFB1,LFB2,LFD1,LFD2,LFC1,PLATE,BYTES,FRAME} from './large.mjs'
import {bakePainting,bakeSamples,MAX_BAKE_PIXELS} from './painting.mjs'
import {driversFor} from '../drivers.mjs'
import {validate} from '../validate.mjs'

export {LFB1,LFB2,LFD1,LFD2,LFC1,FRAME}

/** The picture size for showing all of a canvas: its own size up to 4,194,304 pixels, then shrunk to fit. */
export function fitPicture(width,height){
  const k=Math.min(1,width*height>4194304?Math.min(4096/Math.max(width,height),Math.sqrt(4194304/(width*height))):1)
  return {columns:Math.max(1,Math.floor(width*k)),rows:Math.max(1,Math.floor(height*k))}
}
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

// The native compiler's clock words. Keep the arithmetic exact.
export function clockWords({id,seconds,offset},hz){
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
  need(bakeSamples(scene)<=MAX_BAKE_PIXELS,'This painting has too many poses for its size to export here. Save a bundle and compile it with Phasepaint Player.')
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
    poses:layer.ends.map((end,i)=>restride(layer.runs,2*(layer.ends[i-1]??0),2*end,width,stride))})))
}
// Baked runs stay on one row of the canvas. LFB1 addresses them on its own pitch.
function restride(runs,from,to,width,stride){
  const out=runs.slice(from,to)
  if(width!==stride)for(let i=0;i<out.length;i+=2){
    const y=Math.floor(out[i]/width),shift=y*(stride-width)
    out[i]+=shift
    out[i+1]+=shift
  }
  return out
}
/** Open decoded painting bytes of any span format with one interface. */
export async function openPaintingFile(wasm,bytes){
  const magic=magicOf(bytes)
  if(magic===LFB2||magic===LFD2||magic===LFC1){
    need(bytes.length%4===0&&bytes.length<=BYTES,'This painting file is damaged.')
    return openLarge(wasm,bytes)
  }
  if(magic===0x31504651||magic===0x32504651)
    throw Error('This is an older palette painting (QFP). Open it in Phasepaint Player.')
  if(magic!==LFB1&&magic!==LFD1)throw Error(bytes[0]===123?
    'This is an editable scene, not a finished painting. Open it in the Scene editor.':
    'This is not a Phasepaint painting.')
  try{return withView(await openProgram(wasm,bytes))}
  catch(e){throw e.code?e:Error('This painting file is damaged.',{cause:e})}
}
// The same view() as a large painting, over the program the Blood reader checked.
function withView(painting){
  let painter
  return Object.freeze(Object.defineProperties({view(request){
    if(!painter){
      const words=wordsOf(painting.copyProgram())
      painter=viewPainter(words,readLayers(words),painting)
    }
    return painter.view(request)
  }},Object.getOwnPropertyDescriptors(painting)))
}

/** Replace inks (0xAABBGGRR, background first) and clock speeds, and crop, without touching paint order or timing exactness. */
export function remixProgram(bytes,{inks,speeds,crop}={}){
  if(magicOf(bytes)===LFD2)bytes=expandDelta(bytes)
  need(magicOf(bytes)!==LFC1,'A painting on a full-colour background cannot be remixed.')
  const words=wordsOf(bytes)
  // The Blood reader expands LFD1 for itself, so a remix takes its expanded copy.
  need(words[0]!==LFD1,'Open an LFD1 painting and remix its copyProgram().')
  const program=readLayers(words)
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
