// Paintings larger than 1720 × 720 (LFB2). The layout is LFB1 with span
// addresses on the painting's own width, which the Blood index cannot read.
// Spans are checked once here, then drawn by the Blood span painter while
// Lifeblood still chooses every pose and event. The SDK ships this file too.
import {openTimeline} from './program.mjs'

export const LFB1=0x3142464c,LFB2=0x3242464c,LFD1=0x3144464c
export const PLATE=[1720,720],BYTES=33554432
const EDGE=4096,AREA=4194304,CELLS=64_000_000
export const need=(ok,message)=>{if(!ok)throw Error(message)}
export const wordsOf=bytes=>new Uint32Array(bytes.slice().buffer)
export const gcd=(a,b)=>{while(b)[a,b]=[b,a%b];return a}

export function assemble(head,layers){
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
export function readLayers(words){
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

// Map each boundary between source cells to the first output cell whose centre
// lies past it, by the portable pixel-centre rule.
function edges(extent,count){
  const first=new Uint16Array(extent+1).fill(count)
  for(let i=count-1;i>=0;i--)first[Math.floor((2*i+1)*extent/(2*count))]=i
  for(let i=extent-1;i>=0;i--)first[i]=Math.min(first[i],first[i+1])
  return first
}

export async function openLarge(wasm,bytes){
  const words=wordsOf(bytes),{width,height,stride,clocks,events,fill,layers}=readLayers(words)
  // Timing reads the same clocks, events and pose counts from an LFB1 program
  // without paint. Its size is never used to draw.
  const head=Array.from(words.subarray(0,8+3*clocks+54*events))
  head[0]=LFB1;head[1]=head[2]=1
  const timeline=await openTimeline(wasm,assemble(head,layers.map(l=>({ink:l.ink,clock:l.clock,poses:Array(l.poses).fill([])}))))
  let e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors?.()
  const area=width*height,poses=layers.reduce((n,l)=>n+l.poses,0)
  const spanWords=layers.reduce((n,l)=>n+words[l.base+l.poses]-words[l.base],0)
  const total=area+4*layers.length+poses+1+spanWords+2+2*clocks
  let cursor
  try{cursor=e.memory.grow(Math.ceil(total/16384))*65536}
  catch(cause){throw Object.assign(RangeError('This painting needs more memory than allowed.',{cause}),{code:'PP_WORK_LIMIT'})}
  const linearBytes=e.memory.buffer.byteLength
  const take=n=>{const view=new Uint32Array(e.memory.buffer,cursor,n);cursor+=4*n;return view}
  const pixels=take(area),headers=take(4*layers.length),index=take(poses+1),spans=take(spanWords),input=take(2+2*clocks)
  let pose=0,filled=0
  const records=layers.map(l=>{
    const record=[l.ink,pose,l.poses,l.clock===64?0:1+l.clock]
    const first=words[l.base]
    for(let p=0;p<l.poses;p++)index[pose++]=(filled+words[l.base+p]-first)/2
    spans.set(words.subarray(first,words[l.base+l.poses]),filled)
    filled+=words[l.base+l.poses]-first
    index[pose]=filled/2
    return record
  })
  input[1]=1
  const palette=Object.freeze([fill,...layers.map(l=>l.ink)])
  const rgba=new Uint8ClampedArray(4*area),out=new Uint32Array(rgba.buffer)
  function drawPhases(ratios,inks=palette,hidden=0n){
    need(e,'This painting is closed.')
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
    let used=0
    layers.forEach((l,i)=>{
      if(l.clock<64&&hidden>>BigInt(l.clock)&1n)return
      headers.set(records[i],used)
      headers[used]=inks[i+1]
      used+=4
    })
    if(!used){out.fill(inks[0]);return rgba}
    need(e.paint(pixels.byteOffset,area,headers.byteOffset,used,index.byteOffset,index.length,
      spans.byteOffset,spans.length,input.byteOffset,input.length,0),'Drawing failed')
    out.set(pixels)
    // Opaque paint is never zero, so zero marks the background.
    for(let i=0;i<area;i++)if(!out[i])out[i]=inks[0]
    return rgba
  }
  const frame=(t,ratios,inks,hidden)=>drawPhases(ratios??timeline.phasesAt(t),inks??palette,hidden??0n)
  // A whole frame each time. Canvas hosts read a missing block list as one upload.
  function project(t,ratios,inks,hidden,{x,y,width:sw,height:sh,w,h},target){
    frame(t,ratios,inks,hidden)
    const result=target??new Uint8ClampedArray(4*w*h)
    if(w===width&&h===height&&sw===w&&sh===h)result.set(rgba)
    else{
      const aligned=result.byteOffset%4===0
      const dst=aligned?new Uint32Array(result.buffer,result.byteOffset,w*h):new Uint32Array(w*h)
      const column=Uint16Array.from({length:w},(_,i)=>x+Math.floor((2*i+1)*sw/(2*w)))
      for(let j=0;j<h;j++){
        const row=(y+Math.floor((2*j+1)*sh/(2*h)))*width
        for(let i=0;i<w;i++)dst[j*w+i]=out[row+column[i]]
      }
      if(!aligned)result.set(new Uint8Array(dst.buffer))
    }
    return target?result:{rgba:result,width:w,height:h}
  }
  // Visible cells of one pose in a view, as merged output runs.
  function sampled(layer,pose,{x,y,width:sw,height:sh},columns,rows){
    const found=[]
    for(let i=words[layer.base+pose];i<words[layer.base+pose+1];i+=2){
      const row=Math.floor(words[i]/stride)
      if(row<y||row>=y+sh||rows[row-y]===rows[row-y+1])continue
      const origin=row*stride+x
      const a=columns[Math.min(sw,Math.max(0,words[i]-origin))],b=columns[Math.min(sw,Math.max(0,words[i+1]-origin))]
      if(a>=b)continue
      if(found.at(-3)===row&&found.at(-1)===a)found[found.length-1]=b
      else found.push(row,a,b)
    }
    return found
  }
  return Object.freeze({...timeline,width,height,palette,drawPhases,project,
    draw:t=>drawPhases(timeline.phasesAt(t)),
    patch:(t,ratios,hidden)=>({rgba:frame(t,ratios,palette,hidden)}),
    invalidate(){},
    close(){e=null},
    memory:Object.freeze({programBytes:bytes.length,linearBytes,maxLinearBytes:linearBytes,shared:false,projected:true,capacityPixels:area}),
    poseDiffers(layer,pose,view){
      const l=layers[layer],columns=edges(view.width,view.w),rows=edges(view.height,view.h)
      const a=sampled(l,pose,view,columns,rows),b=sampled(l,(pose||l.poses)-1,view,columns,rows)
      return a.length!==b.length||a.some((v,i)=>v!==b[i])
    },
    copyProgram:()=>bytes.slice()})
}
