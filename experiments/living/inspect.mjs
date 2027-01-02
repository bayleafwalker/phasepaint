// Inspect any v2 scene as it will play once exported, straight from its baked
// layers. Nothing here is sized by the canvas.
import {bakePainting} from './lifeblood/painting.mjs'
import {clockWords,fitPicture} from './lifeblood/painting-file.mjs'
import {driversFor} from './drivers.mjs'
import {windowPainter,windowOwners} from './window.mjs'

export const LONGEST=1000000
const TILE=1048576,EDGE=512
const gcd=(a,b)=>{while(b)[a,b]=[b,a%b];return a}

/** What reveal.mjs reads of a program, plus draw(window, ratios) and owners(ratios, x, y). */
export function inspector(scene,hz=144,cache=new WeakMap()){
  const draw=windowPainter(scene,cache),baked=bakePainting(scene,cache),{width,height}=scene
  const drivers=driversFor(scene),schedule=scene.clocks.map(({id})=>clockWords(drivers.find(d=>d.id===id),hz))
  const named=ratios=>Object.fromEntries(scene.clocks.map(({id},i)=>[id,ratios[i].map(BigInt)]))
  const {columns,rows}=fitPicture(width,height)
  return {scene,hz,width:columns,height:rows,stride:width,clockCount:schedule.length,schedule,baked,
    layers:baked.map(({clock,ends})=>({clock:clock<0?null:clock,poses:ends.length})),
    ratiosAt:t=>schedule.map(([m,s,o])=>[(t*s+o)%m,m]),
    draw:(part,ratios)=>draw(part,named(ratios)),
    drawPhases:ratios=>draw({x:0,y:0,w:width,h:height,columns,rows},named(ratios)),
    owners:(ratios,x,y)=>windowOwners(scene,draw,named(ratios),x,y),
    /** Bit i is set when layer i paints this pixel. */
    stackAtPhases(ratios,x,y){
      const at=y*width+x
      return baked.reduce((mask,{clock,ends,runs},i)=>{
        const slot=clock<0?0:Number(BigInt(ratios[clock][0])*BigInt(ends.length)/BigInt(ratios[clock][1]))
        let lo=slot?ends[slot-1]:0,hi=ends[slot]
        while(lo<hi){const mid=(lo+hi)>>1;if(runs[2*mid+1]<=at)lo=mid+1;else hi=mid}
        return lo<ends[slot]&&runs[2*lo]<=at?mask|1n<<BigInt(i):mask
      },0n)
    }}
}

// Pixels that exactly one of two poses covers, and the rectangle around them.
// Spans are sorted and stay on one row, so their edges merge in one pass.
function difference({ends,runs},a,b,width,visit){
  let i=2*(a?ends[a-1]:0),j=2*(b?ends[b-1]:0),last=0,count=0,x0=width,y0=Infinity,x1=0,y1=0
  const enda=2*ends[a],endb=2*ends[b]
  while(i<enda||j<endb){
    const u=i<enda?runs[i]:Infinity,v=j<endb?runs[j]:Infinity,at=Math.min(u,v)
    // An odd index is inside a span of that pose.
    if((i^j)&1&&at>last){
      const y=Math.floor(last/width),x=last-y*width
      count+=at-last
      visit?.(x,y,at-last)
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+at-last);y1=y+1
    }
    if(u===at)i++
    if(v===at)j++
    last=at
  }
  return {count,x0,y0,x1,y1}
}

/**
 * Find the sample of one loop at which the most pixels change from the sample
 * before it, the earliest if several tie. The sum of what each layer changes
 * bounds a transition, so the search draws the promising ones and stops when
 * no other can win. complete is false if it ran out of time, or the loop is
 * longer than LONGEST samples.
 */
export async function busiest(source,{budget=4000,pause=()=>new Promise(r=>setTimeout(r))}={}){
  const until=performance.now()+budget,{baked,schedule,ratiosAt}=source,stride=source.stride
  const loop=schedule.reduce((n,[m,s])=>{const p=BigInt(m/gcd(m,s));return n/gcd(n,p)*p},1n)
  const whole=loop<=BigInt(LONGEST),n=whole?Number(loop):LONGEST
  const slotAt=({clock,ends},t)=>{const [m,s,o]=schedule[clock];return Math.floor((t*s+o)%m*ends.length/m)}
  const moving=baked.filter(l=>l.clock>=0&&l.ends.length>1),bound=new Float64Array(n)
  const change=(layer,a,b)=>{
    const key=a*layer.ends.length+b
    if(!layer.changes?.has(key))(layer.changes??=new Map()).set(key,difference(layer.baked,a,b,stride))
    return layer.changes.get(key)
  }
  const layers=moving.map(l=>({baked:l,clock:l.clock,ends:l.ends}))
  for(const layer of layers){
    const [m,s,o]=schedule[layer.clock],poses=layer.ends.length
    let was=slotAt(layer,n-1),at=o
    for(let t=0;t<n;t++){
      const slot=Math.floor(at*poses/m)
      if(slot!==was&&(t||whole))bound[t]+=change(layer,was,slot).count
      was=slot
      at+=s
      if(at>=m)at-=m
    }
    await pause()
  }
  const order=Uint32Array.from(bound.keys()).filter(t=>bound[t]).sort((a,b)=>bound[b]-bound[a]||a-b)
  if(!order.length)throw Error('Nothing in this painting changes.')
  const before=t=>t?t-1:n-1,seen=new Set()
  let best=null,complete=whole,rest=performance.now()
  for(const t of order){
    if(best&&bound[t]<best.count)break
    const poses=layers.map(l=>[slotAt(l,before(t)),slotAt(l,t)]),key=poses.join()
    if(seen.has(key))continue
    seen.add(key)
    const now=performance.now()
    if(best&&now>until){complete=false;break}
    if(now-rest>40){await pause();rest=performance.now()}
    const found=compare(source,ratiosAt(before(t)),ratiosAt(t),layers.flatMap((l,i)=>
      poses[i][0]===poses[i][1]?[]:[{...change(l,...poses[i]),each:visit=>difference(l.baked,...poses[i],stride,visit)}]),until)
    if(!found){complete=false;if(best)break;throw Error('Too much of this painting changes at once to compare here.')}
    if(!best||found.count>best.count||found.count===best.count&&t<best.tick)best={...found,tick:t}
  }
  return {...best,complete}
}

function touched(changes,{width,height}){
  const keys=new Set(),across=Math.ceil(width/EDGE)
  for(const {each} of changes)each((x,y,length)=>{
    const row=Math.floor(y/EDGE)*across
    for(let i=Math.floor(x/EDGE);i*EDGE<x+length;i++)keys.add(row+i)
  })
  return [...keys].sort((a,b)=>a-b).map(k=>{
    const x=k%across*EDGE,y=Math.floor(k/across)*EDGE
    return {x,y,w:Math.min(EDGE,width-x),h:Math.min(EDGE,height-y)}
  })
}
// Draw both samples where a layer changed and count what differs.
function compare(source,a,b,changes,until){
  const x=Math.min(...changes.map(c=>c.x0)),y=Math.min(...changes.map(c=>c.y0))
  const w=Math.max(...changes.map(c=>c.x1))-x,bottom=Math.max(...changes.map(c=>c.y1))
  // Small areas keep raster order. In large ones, visit only tiles a change reaches.
  const parts=w*(bottom-y)<=TILE?[{x,y,w,h:bottom-y}]:touched(changes,source.scene),tiles=[]
  const scan=(tile,visit)=>{
    const [p,q]=[a,b].map(r=>new Uint32Array(source.draw(tile,r).buffer))
    for(let i=0;i<p.length;i++)if(p[i]!==q[i])visit(i)
  }
  let count=0
  for(const part of parts){
    if(tiles.length&&performance.now()>until)return null
    const tile={...part,columns:part.w,rows:part.h,from:count}
    scan(tile,()=>count++)
    tiles.push(tile)
  }
  return {count,at(index){
    if(!Number.isInteger(index)||index<0||index>=count)throw Error('No changed pixel at this index')
    // Unchanged tiles share their start with the next, so take the last.
    const tile=tiles.findLast(t=>t.from<=index)
    let skip=index-tile.from,cell
    scan(tile,i=>{if(!skip--)cell=i})
    const px=tile.x+cell%tile.w,py=tile.y+Math.floor(cell/tile.w)
    return {x:px,y:py,layers:[a,b].map(r=>source.owners(r,px,py))}
  }}
}
