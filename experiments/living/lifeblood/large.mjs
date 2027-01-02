// Paintings larger than 1720 × 720 (LFB2, LFD2), and views of any span painting.
// A player never holds a buffer the size of the canvas: it finds each sampled
// row's spans by binary search and writes only output cells. Lifeblood still
// checks the clocks and events and chooses every pose. The SDK ships this file.
import {openTimeline} from './program.mjs'

export const LFB1=0x3142464c,LFB2=0x3242464c,LFD1=0x3144464c,LFD2=0x3244464c
export const PLATE=[1720,720],BYTES=33554432
/** The largest whole frame `draw` offers. Larger canvases are drawn as views. */
export const FRAME=16777216
const EDGE=1048576,AREA=0xffffffff,CELLS=64_000_000
export const need=(ok,message)=>{if(!ok)throw Error(message)}
export const wordsOf=bytes=>new Uint32Array(bytes.slice().buffer)
export const gcd=(a,b)=>{while(b)[a,b]=[b,a%b];return a}
const DAMAGED='This painting file is damaged.'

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
  need(head[0]!==LFB1||cells<=CELLS,'This painting paints over 64 million cells across its poses.')
  return new Uint8Array(words.buffer)
}

// Walk the layer directory, calling pose(first word, end word) for each pose.
function walk(words,pose){
  const [,width,height,,clocks,count,events]=words,large=words[0]===LFB2||words[0]===LFD2
  need(words.length>=8&&width>0&&height>0&&
    (large?width<=EDGE&&height<=EDGE&&width*height<=AREA:width<=PLATE[0]&&height<=PLATE[1])&&
    clocks<=64&&events<=64&&count>0&&count<=64,DAMAGED)
  let at=8+3*clocks+54*events
  const layers=[]
  for(let layer=0;layer<count;layer++){
    need(at+5<=words.length&&words[at]>>>24===255,DAMAGED)
    const ink=words[at],clock=words[at+1],poses=words[at+2],base=at+3
    need(poses>0&&poses<=4096&&(clock<clocks||(clock===64&&poses===1)),DAMAGED)
    at=base+poses+1
    need(at<=words.length&&words[base]===at,DAMAGED)
    for(let p=1;p<=poses;p++){
      const end=words[base+p]
      need(end>=at&&end<=words.length&&(end-at)%2===0,DAMAGED)
      pose(at,end)
      at=end
    }
    layers.push({ink,clock,poses,base})
  }
  need(at===words.length,DAMAGED)
  return {width,height,stride:large?width:PLATE[0],clocks,events,fill:words[7],layers}
}

// The same acceptance rules as life_index_on, apart from the clock and event
// records, which the Blood index checks inside the timing program.
export function readLayers(words){
  const [magic,width,height]=words,large=magic===LFB2,stride=large?width:PLATE[0]
  need((large||magic===LFB1)&&words[7]>>>24===255,DAMAGED)
  let cells=0
  return walk(words,(at,end)=>{
    for(let last=0;at<end;at+=2){
      const a=words[at],b=words[at+1],row=Math.floor(a/stride)
      need(a>=last&&b>a&&row<height&&b<=row*stride+width,DAMAGED)
      last=b
      cells+=b-a
    }
    need(large||cells<=CELLS,DAMAGED)
  })
}

/** Undo the LFD2 span transport, giving LFB2 bytes. readLayers checks the result. */
export function expandDelta(bytes){
  need(bytes.length%4===0&&bytes.length>=32&&bytes.length<=BYTES,DAMAGED)
  const words=wordsOf(bytes),area=words[1]*words[2],width=words[1]
  need(words[0]===LFD2,DAMAGED)
  let pos=0,limit=0
  function number(){
    for(let value=0,scale=1;scale<=2**28;scale*=128){
      need(pos<limit,DAMAGED)
      const byte=bytes[pos++]
      value+=(byte&127)*scale
      if(byte<128){
        need(byte&&value<=AREA,DAMAGED)
        return value
      }
    }
    throw Error(DAMAGED)
  }
  walk(words,(at,end)=>{
    pos=4*at;limit=4*end
    while(pos<limit&&!bytes[pos])pos++
    for(let prior=0;at<end;at+=2){
      const left=prior+number()-1,length=number()
      prior=left+length
      need(pos>=4*(at+2)&&prior<=area&&left%width+length<=width,DAMAGED)
      words[at]=left
      words[at+1]=prior
    }
    need(pos===limit,DAMAGED)
  })
  words[0]=LFB2
  return new Uint8Array(words.buffer)
}

// The first output cell whose centre lies at or past a source edge, by the
// portable pixel-centre rule. Edges and counts stay far inside 2^53.
const first=(edge,extent,count)=>Math.ceil((2*count*edge-extent)/(2*extent))
const source=(cell,extent,count)=>Math.floor((2*cell+1)*extent/(2*count))

// The first span of [i,to) ending after a source address. Spans of a pose are
// disjoint and sorted, so their ends are sorted too.
function seek(words,i,to,address){
  if(i>=to||words[i+1]>address)return i
  let low=i,high=i+2,step=2
  while(high<to&&words[high+1]<=address){low=high;step*=2;high=low+step}
  if(high>to)high=to
  while(high-low>2){
    const mid=low+(((high-low)>>>2)<<1)
    if(words[mid+1]<=address)low=mid
    else high=mid
  }
  return high
}

// Every run of output cells [i0,i1) on output rows [j0,j1) that one pose covers
// inside a region of the output grid. Cost follows the sampled rows and the
// pose's spans there, whatever the canvas size.
function visit(words,from,to,stride,view,region,emit){
  const {x,y,width,height,w,h}=view,{left,top,right,bottom}=region
  const x0=source(left,width,w),x1=source(right-1,width,w)+1
  let i=from
  for(let j=top;j<bottom&&i<to;){
    const row=y+source(j,height,h),start=row*stride+x
    let next=Math.min(bottom,first(row+1-y,height,h))
    if(next<=j)next=j+1
    i=seek(words,i,to,start+x0)
    const stop=start+x1
    for(;i<to&&words[i]<stop;i+=2){
      let a=words[i]-start,b=words[i+1]-start
      if(a<0)a=0
      if(b>width)b=width
      let i0=first(a,width,w),i1=first(b,width,w)
      if(i0<left)i0=left
      if(i1>right)i1=right
      if(i0<i1)emit(i0,i1,j,next)
    }
    // Skip unsampled source rows without reading their spans.
    j=next
  }
}

// Paint one region of a view: background, then each pose in paint order.
function paint(words,stride,view,region,background,poses,out){
  const {w}=view,{left,top,right,bottom}=region
  if(!left&&right===w)out.fill(background,top*w,bottom*w)
  else for(let j=top;j<bottom;j++)out.fill(background,j*w+left,j*w+right)
  let ink
  const fill=(i0,i1,j0,j1)=>{
    for(let j=j0;j<j1;j++){
      const end=j*w+i1
      let k=j*w+i0
      if(end-k<24)while(k<end)out[k++]=ink
      else out.fill(ink,k,end)
    }
  }
  for(const pose of poses){
    if(!pose)continue
    ink=pose.ink
    visit(words,pose.from,pose.to,stride,view,region,fill)
  }
}

// A retained view. Repaint only the 8 × 8 blocks that a changed pose leaves or
// enters, and report them so a host can upload only those.
function surface(words,stride){
  let key,pixels,prior
  function update(view,background,poses){
    const {x,y,width,height,w,h}=view,count=w*h
    const next=[x,y,width,height,w,h,background,...poses.map(p=>p?.ink??0)].join()
    const columns=Math.ceil(w/8),rows=Math.ceil(h/8),blocks=new Uint8Array(columns*rows),rects=[]
    const reset=next!==key
    key=undefined
    if(pixels?.length!==count)pixels=new Uint32Array(count)
    const all={left:0,top:0,right:w,bottom:h}
    let marked=0
    if(reset){
      blocks.fill(1)
      marked=blocks.length
    }else{
      const mark=(i0,i1,j0,j1)=>{
        for(let row=j0>>3,last=(j1-1)>>3;row<=last;row++)
          for(let k=row*columns+(i0>>3),end=row*columns+((i1-1)>>3);k<=end;k++){
            marked+=1-blocks[k]
            blocks[k]=1
          }
      }
      poses.forEach((pose,l)=>{
        const old=prior[l]
        if(old?.from===pose?.from&&old?.to===pose?.to)return
        for(const p of [old,pose])if(p)visit(words,p.from,p.to,stride,view,all,mark)
      })
    }
    if(reset||marked*4>blocks.length){
      if(marked)paint(words,stride,view,all,background,poses,pixels)
      if(marked*2>blocks.length)rects.push(0,0,w,h)
    }
    const partial=!reset&&marked*4<=blocks.length
    if(marked&&!rects.length){
      for(let row=0;row<rows;row++)for(let col=0;col<columns;){
        if(!blocks[row*columns+col]){col++;continue}
        const start=col
        while(col<columns&&blocks[row*columns+col])col++
        const region={left:8*start,top:8*row,right:Math.min(w,8*col),bottom:Math.min(h,8*row+8)}
        if(partial)paint(words,stride,view,region,background,poses,pixels)
        rects.push(region.left,region.top,region.right-region.left,region.bottom-region.top)
      }
    }
    key=next
    prior=poses
    return {rgba:new Uint8ClampedArray(pixels.buffer),blocks,columns,rows,rects,width:w,height:h}
  }
  return {update,invalidate(){key=undefined}}
}

const inside=(v,{width,height})=>
  [v.x,v.y,v.width,v.height,v.w,v.h].every(Number.isSafeInteger)&&v.x>=0&&v.y>=0&&v.width>0&&v.height>0&&
  v.x+v.width<=width&&v.y+v.height<=height&&v.w>0&&v.h>0&&v.w*v.h<=FRAME

/**
 * Draw views of a checked LFB1 or LFB2 program. `timing` is the opened painting
 * or timeline that owns its clocks. Nothing here is sized by the canvas.
 */
export function viewPainter(words,program,timing){
  const {stride,clocks,fill,layers}=program
  const palette=Object.freeze([fill,...layers.map(l=>l.ink)])
  // The pose each visible layer holds for a set of phase ratios.
  function select(ratios,inks=palette,hidden=0n){
    need(Array.isArray(ratios)&&ratios.length===clocks,'Expected '+clocks+' phase pairs in clock order')
    need(Array.isArray(inks)&&inks.length===palette.length&&inks.every(c=>Number.isInteger(c)&&c>=0xff000000&&c<=0xffffffff),
      'Expected one opaque ink per palette entry')
    need(typeof hidden==='bigint'&&hidden>=0n&&!(hidden>>BigInt(clocks)),'Expected a mask of this painting\'s clocks')
    const turns=ratios.map(([n,d],i)=>{
      n=BigInt(n);d=BigInt(d)
      need(d>0n,'Clock '+i+' denominator must be positive')
      n=(n%d+d)%d
      if(d>0xffffffffn){const g=gcd(n,d);n/=g;d/=g}
      need(d<=0xffffffffn,'Clock '+i+' denominator exceeds u32 after reduction')
      return [Number(n),Number(d)]
    })
    return {background:inks[0],poses:layers.map((l,i)=>{
      if(l.clock<64&&hidden>>BigInt(l.clock)&1n)return null
      // Exact: n*poses stays below 2^44.
      const slot=l.clock<64?Math.floor(turns[l.clock][0]*l.poses/turns[l.clock][1]):0
      return {from:words[l.base+slot],to:words[l.base+slot+1],ink:inks[i+1]}
    })}
  }
  // Write one view as packed RGBA8 into a caller's buffer, or a new one.
  function render(view,{background,poses},target){
    need(inside(view,program),'The view must stay inside the painting, with at most '+FRAME+' output pixels.')
    const count=view.w*view.h
    need(!target||target.byteLength>=4*count,'The target is too small for this view.')
    const aligned=target&&target.byteOffset%4===0
    const out=aligned?new Uint32Array(target.buffer,target.byteOffset,count):new Uint32Array(count)
    paint(words,stride,view,{left:0,top:0,right:view.w,bottom:view.h},background,poses,out)
    if(!target)return new Uint8ClampedArray(out.buffer)
    if(!aligned)target.set(new Uint8Array(out.buffer))
    return target
  }
  /** Draw a world rectangle into a columns × rows grid. */
  function view({x=0,y=0,w=program.width-x,h=program.height-y,columns=w,rows=h,sample=0,phases,inks,hidden,target}={}){
    return render({x,y,width:w,height:h,w:columns,h:rows},select(phases??timing.phasesAt(sample),inks,hidden),target)
  }
  return {palette,select,render,view}
}

export async function openLarge(wasm,bytes){
  if(bytes.length>=4&&new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true)===LFD2)bytes=expandDelta(bytes)
  need(bytes.length%4===0&&bytes.length<=BYTES,DAMAGED)
  let words=wordsOf(bytes)
  const program=readLayers(words),{width,height,stride,clocks,events,layers}=program
  // Timing reads the same clocks, events and pose counts from an LFB1 program
  // without paint. Its size is never used to draw.
  const head=Array.from(words.subarray(0,8+3*clocks+54*events))
  head[0]=LFB1;head[1]=head[2]=1
  const timeline=await openTimeline(wasm,assemble(head,layers.map(l=>({ink:l.ink,clock:l.clock,poses:Array(l.poses).fill([])}))))
  const painter=viewPainter(words,program,timeline),{palette}=painter
  const retained=surface(words,stride)
  // Extents for hosts that estimate work and damage before drawing.
  let boxBytes=0
  const bounds=layers.map(({clock,poses,base})=>{
    const boxes=poses>1?new Uint32Array(4*poses):null
    boxBytes+=boxes?.byteLength??0
    let x0=width,y0=height,x1=0,y1=0,spans=0,writes=0
    for(let p=0;p<poses;p++){
      const from=words[base+p],to=words[base+p+1]
      let l=width,t=height,r=0,b=0,cells=0
      for(let i=from;i<to;i+=2){
        const y=Math.floor(words[i]/stride),x=words[i]-y*stride,length=words[i+1]-words[i]
        cells+=length
        if(x<l)l=x
        if(x+length>r)r=x+length
        if(y<t)t=y
        b=y+1
      }
      boxes?.set([l,t,r,b],4*p)
      x0=Math.min(x0,l);y0=Math.min(y0,t);x1=Math.max(x1,r);y1=Math.max(y1,b)
      spans=Math.max(spans,(to-from)/2)
      writes=Math.max(writes,cells)
    }
    return {clock:clock===64?null:clock,poses,boxes,x0,y0,x1,y1,spans,writes,runWords:words[base+poses]-words[base]}
  })
  // The wasm timeline holds 18 pages. The program and its boxes stay in the host.
  const linearBytes=18*65536+words.byteLength+boxBytes
  const whole={x:0,y:0,width,height,w:width,h:height}
  let frame,closed=false
  function live(){need(!closed,'This painting is closed.')}
  function offered(){
    need(width*height<=FRAME,'This painting is too large to draw whole ('+width+' × '+height+'). Draw a part of it with view().')
  }
  function drawPhases(ratios,inks,hidden){
    live();offered()
    const selected=painter.select(ratios,inks,hidden)
    frame??=new Uint8ClampedArray(4*width*height)
    return painter.render(whole,selected,frame)
  }
  // With a null target, keep this view and repaint only what changed.
  function project(t,ratios,inks,hidden,view,target){
    live()
    const selected=painter.select(ratios??timeline.phasesAt(t),inks,hidden)
    need(inside(view,program),'The view must stay inside the painting, with at most '+FRAME+' output pixels.')
    if(target===null)return retained.update(view,selected.background,selected.poses)
    const result=painter.render(view,selected,target)
    return target?result:{rgba:result,width:view.w,height:view.h}
  }
  // The output cells one pose covers, as merged runs.
  function sampled(layer,pose,view){
    const {base}=layers[layer],found=[]
    visit(words,words[base+pose],words[base+pose+1],stride,view,{left:0,top:0,right:view.w,bottom:view.h},(i0,i1,j0)=>{
      if(found.at(-3)===j0&&found.at(-1)===i0)found[found.length-1]=i1
      else found.push(j0,i0,i1)
    })
    return found
  }
  let last
  return Object.freeze({...timeline,width,height,palette,drawPhases,project,summary:{bounds,
      prelude:words.subarray(0,8+3*clocks+54*events),programBytes:words.byteLength},
    draw:t=>drawPhases(timeline.phasesAt(t)),
    patch(t,ratios,hidden){offered();return project(t,ratios,undefined,hidden,whole,null)},
    view(request){live();return painter.view(request)},
    invalidate(){retained.invalidate()},
    close(){closed=true;words=frame=null;retained.invalidate()},
    memory:Object.freeze({programBytes:words.byteLength,linearBytes,maxLinearBytes:linearBytes,shared:false,projected:true,
      capacityPixels:Math.min(width*height,FRAME)}),
    poseDiffers(layer,pose,view){
      const key=[layer,view.x,view.y,view.width,view.height,view.w,view.h].join()
      const before=pose&&last?.key===key&&last.pose===pose-1?last.runs:sampled(layer,(pose||layers[layer].poses)-1,view)
      const runs=sampled(layer,pose,view)
      last={key,pose,runs}
      return before.length!==runs.length||before.some((v,i)=>v!==runs[i])
    },
    copyProgram:()=>{live();return new Uint8Array(words.slice().buffer)}})
}
