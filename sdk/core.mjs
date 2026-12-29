// Lifeblood host contract. No DOM, I/O, wall clock or implicit playback.
import {openMedia} from './media/index.mjs'
import {openProgram} from './program.mjs'

const MAX=(1n<<64n)-1n
function sample(value=0n){
  if(Number.isSafeInteger(value))value=BigInt(value)
  if(typeof value!=='bigint'||value<0n||value>MAX)throw RangeError('Expected u64 sample')
  return value
}
function checkedView(info,r,canvas,limit){
  const {x=0,y=0,width=info.width,height=info.height}=r.viewport??{}
  const w=r.outputWidth??canvas?.width??width,h=r.outputHeight??canvas?.height??height
  if(![x,y,width,height,w,h].every(Number.isSafeInteger)||x<0||y<0||width<1||height<1||
      x+width>info.width||y+height>info.height||w<1||h<1||w>3440||h>1440||w*h>limit||
      (canvas&&(canvas.width!==w||canvas.height!==h)))throw RangeError('Invalid viewport or output')
  return {x,y,width,height,w,h}
}
function turns(program,clocks,r){
  const t=sample(r.sample)
  if(!r.phases&&!r.palette)return null
  const overrides=r.phases??{}
  if(typeof overrides!=='object'||Array.isArray(overrides)||
    Object.keys(overrides).some(key=>!clocks.includes(key)))throw RangeError('Unknown phase')
  return program.schedule.map(([d,s,o],i)=>Object.hasOwn(overrides,clocks[i])?
    overrides[clocks[i]]:[(t*BigInt(s)+BigInt(o))%BigInt(d),d])
}
// First possible change. Passing over a narrow event or wrapping to the same
// pose may wake a host early. Never sleep through a boundary.
function inspect(p){
  // The Blood index has validated every span and expanded transport deltas.
  const words=new Uint32Array(p.copyProgram().buffer)
  let at=8+3*p.clockCount+54*words[6],maxSpans=0,maxPainted=0
  const layers=p.layers.map(({clock,poses})=>{
    const base=at+3
    let x0=p.width,x1=0,y0=p.height,y1=0,spans=0,pixels=0
    for(let i=0;i<poses;i++){
      const end=words[base+i+1]
      spans=Math.max(spans,(end-words[base+i])/2)
      let count=0
      for(let j=words[base+i];j<end;j+=2){
        const x=words[j]%1720,y=Math.floor(words[j]/1720),length=words[j+1]-words[j]
        count+=length
        x0=Math.min(x0,x);y0=Math.min(y0,y)
        x1=Math.max(x1,x+length);y1=Math.max(y1,y+1)
      }
      pixels=Math.max(pixels,count)
    }
    at=words[base+poses]
    maxSpans+=spans;maxPainted+=pixels
    return {clock,poses,x0,x1,y0,y1,start:words[base],end:at}
  })
  const cost=Object.freeze({maxSpans,maxSourceWrites:p.width*p.height+maxPainted,
    sourceBytes:p.width*p.height*4,programBytes:words.byteLength})
  const edges=p.schedule.map(()=>new Set())
  for(let i=0;i<words[6];i++){
    const at=8+3*p.clockCount+54*i,slot=words[at],d=BigInt(p.schedule[slot][0])
    for(const j of [1,3]){
      const b=BigInt(words[at+j+1])
      edges[slot].add(Number((d*BigInt(words[at+j])+b-1n)/b))
    }
  }
  return {layers,cost,events:edges,words}
}
function boundaries(p,index,v,includeEvents){
  const edges=index.events.map(set=>includeEvents?new Set(set):new Set())
  for(const {clock,poses,x0,x1,y0,y1,start,end} of index.layers){
    if(clock===null||poses===1||x1<=v.x||x0>=v.x+v.width||y1<=v.y||y0>=v.y+v.height)continue
    // Look through every pose, including spans currently outside the view.
    // Rebuild only on viewport changes. Occlusion can make this conservative.
    const {words}=index
    let visible=false
    for(let j=start;j<end;j+=2){
      const x=words[j]%1720,y=Math.floor(words[j]/1720)
      if(y>=v.y&&y<v.y+v.height&&x<v.x+v.width&&x+words[j+1]-words[j]>v.x){
        visible=true;break
      }
    }
    if(!visible)continue
    for(let i=0;i<poses;i++)edges[clock].add(Math.ceil(i*p.schedule[clock][0]/poses))
  }
  return edges
}
function deadline(p,edges,clocks,r){
  const t=sample(r.sample)
  let next=MAX+1n
  for(let i=0;i<edges.length;i++){
    const [d,s,o]=p.schedule[i]
    if(!s||Object.hasOwn(r.phases??{},clocks[i]))continue
    const n=Number((t*BigInt(s)+BigInt(o))%BigInt(d))
    for(const edge of edges[i]){
      const distance=edge>n?edge-n:edge+d-n
      const when=t+BigInt(Math.ceil(distance/s))
      if(when<next)next=when
    }
  }
  return next>MAX?null:next
}
function transfer(src,stride,{x,y,width,height,w,h},dst){
  if(!x&&!y&&width===w&&height===h&&stride===w){dst.set(src.subarray(0,w*h*4));return}
  for(let j=0;j<h;j++){
    const row=(y+Math.floor((2*j+1)*height/(2*h)))*stride+x
    for(let i=0;i<w;i++){
      const a=4*(row+Math.floor((2*i+1)*width/(2*w))),b=4*(j*w+i)
      for(let k=0;k<4;k++)dst[b+k]=src[a+k]
    }
  }
}
export async function open(input,{limits={},life,backend}={}){
  const maxPixels=limits.maxPixels??3440*1440
  if(!Number.isSafeInteger(maxPixels)||maxPixels<1)throw RangeError('Invalid output budget')
  const {maxPixels:_,maxSpans=64000000,maxSourceWrites=66000000,...policy}=limits
  if(![maxSpans,maxSourceWrites].every(n=>Number.isSafeInteger(n)&&n>=0))throw RangeError('Invalid work budget')
  const media=await openMedia(input,policy)
  const {bytes,...details}=media
  const clocks=Object.freeze([...details.clocks])
  const layers=details.profile==='layers'
  const wasm=layers?new Uint8Array(typeof life==='function'?await life():life):null
  let first=layers?await openProgram(wasm,bytes):null
  const index=layers?inspect(first):null
  const info=Object.freeze({...details,clocks,cost:index?.cost??null})
  if(!layers&&!backend)throw Error('Missing backend for '+info.profile)
  if(index&&(index.cost.maxSpans>maxSpans||index.cost.maxSourceWrites>maxSourceWrites))
    throw RangeError('Exceeds draw budget')
  let closed=false
  return Object.freeze({info,close(){closed=true;first=null},
    async createRenderer({canvas}={}){
      if(closed)throw Error('Scene closed')
      let p=first
      first=null
      if(!p)p=layers?await openProgram(wasm,bytes):await backend(media,canvas)
      const context=layers&&canvas?canvas.getContext('2d',{alpha:false}):null
      if(layers&&canvas&&!context)throw Error('Canvas unavailable')
      let image,window,edges,borrowed
      function live(){if(!p)throw Error('Renderer closed')}
      return Object.freeze({
        close(){p?.close?.();p=null;image=null;borrowed=null},
        nextChange(r={},includeEvents=true){
          live()
          const v=checkedView(info,r,canvas,maxPixels)
          if(layers){
            if(!window||window.x!==v.x||window.y!==v.y||window.width!==v.width||
               window.height!==v.height||window.includeEvents!==includeEvents){
              edges=boundaries(p,index,v,includeEvents)
              window={...v,includeEvents}
            }
            return deadline(p,edges,clocks,r)
          }
          const t=sample(r.sample)
          return t===MAX?null:t+1n
        },
        events(r={}){
          live()
          if(!layers)return []
          const ratios=turns(p,clocks,r)
          return ratios?p.eventsAtPhases(ratios):p.events(sample(r.sample))
        },
        draw(r={},target){
          live()
          const t=sample(r.sample),v=checkedView(info,r,canvas,maxPixels)
          if(!layers){
            if(target||r.phases||r.palette)throw Error('Unsupported GPU target or inputs')
            return p.draw(t,v)
          }
          if(target!==undefined&&(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||
            target.buffer===borrowed||target.byteLength<v.w*v.h*4))throw RangeError('Expected caller-owned RGBA8 output')
          const ratios=turns(p,clocks,r)
          const src=ratios?p.drawPhases(ratios,r.palette):p.draw(t)
          borrowed=src.buffer
          if(!target&&!context&&!v.x&&!v.y&&v.w===info.width&&v.h===info.height&&
            v.width===v.w&&v.height===v.h)return src
          if(context&&(!image||image.width!==v.w||image.height!==v.h))image=context.createImageData(v.w,v.h)
          const dst=target??image?.data??new Uint8ClampedArray(v.w*v.h*4)
          transfer(src,p.width,v,dst)
          if(context){
            if(image.data!==dst)image.data.set(dst.subarray(0,image.data.length))
            context.putImageData(image,0,0)
          }
          return dst
        }
      })
    }
  })
}
export const Phasepaint=Object.freeze({open})
