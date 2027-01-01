// PN01. Integer world-space scan conversion with one optional mirrored plane.
// No media-supplied expressions, scripts, resource paths or recursion.
const maxU64=(1n<<64n)-1n, maxBytes=3*1024*1024, maxCoord=4000000
const check=(condition,message='Invalid PN01')=>{if(!condition)throw RangeError(message)}
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b
const list=(v,a,b=a)=>Array.isArray(v)&&int(v.length,a,b)
const coord=n=>int(n,-maxCoord,maxCoord)
const bounded=(v,d)=>{if(v===undefined)return d;check(int(v,1,Number.MAX_SAFE_INTEGER));return Math.min(d,v)}
function time(t=0n){
  if(Number.isSafeInteger(t))t=BigInt(t)
  check(typeof t==='bigint'&&t>=0n&&t<=maxU64,'Invalid sample')
  return t
}
function parse(input,limits){
  if(input instanceof ArrayBuffer)input=new Uint8Array(input)
  const regional=input instanceof Uint8Array&&input[0]===80&&input[1]===86&&input[2]===48&&input[3]===49
  const limit=maxBytes+(regional?20:0)
  check(input instanceof Uint8Array&&input.length>=(regional?26:6)&&input.length<=bounded(limits.maxBytes,limit)&&
    input.length<=bounded(limits.maxDecodedBytes,limit),'PN01 byte limit')
  let coverage
  if(regional){
    const v=new DataView(input.buffer,input.byteOffset,20)
    coverage=Object.freeze({x:v.getUint32(4,true),y:v.getUint32(8,true),
      width:v.getUint32(12,true),height:v.getUint32(16,true)})
    input=input.subarray(20)
  }
  check(input[0]===80&&input[1]===78&&input[2]===48&&input[3]===49)
  // JSON.parse can silently round a fraction to an integer. PN01 uses
  // integer tokens only. Preserve a leading BOM so JSON rejects it too.
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input.subarray(4))
  let quoted=false
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(quoted&&c==='\\'){i++;continue}
    if(c==='"')quoted=!quoted
    else if(!quoted&&(c==='.'||c==='e'||c==='E'))throw RangeError('Expected PN01 integer')
  }
  const obj=JSON.parse(text)
  check(list(obj,9))
  const [title,width,height,hz,clocks,paints,before,mirror,after]=obj
  check(typeof title==='string'&&title.length<=160&&title.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(title)&&
    int(width,1,bounded(limits.maxWidth,maxCoord))&&
    int(height,1,bounded(limits.maxHeight,maxCoord))&&int(hz,1,240)&&list(clocks,0,32))
  const names=new Set()
  for(const entry of clocks){
    check(list(entry,2)&&typeof entry[0]==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(entry[0])&&
      !names.has(entry[0])&&int(entry[1],1,10000000))
    names.add(entry[0])
  }
  const clock=c=>int(c,0,clocks.length-1)
  check(list(paints,1,2048))
  for(const p of paints){
    check(list(p,7)&&int(p[0],0,0xffffff)&&int(p[1],0,0xffffff)&&coord(p[2])&&coord(p[3])&&
      p[3]>=p[2]&&int(p[4],1,255)&&(p[5]===-1||clock(p[5]))&&int(p[6],0,10000000))
  }
  if(mirror!==null)check(list(mirror,4)&&int(mirror[0],1,height-1)&&clock(mirror[1])&&
    int(mirror[2],0,width)&&int(mirror[3],1,height))
  let shapes=0,coords=0,groups=0,vertices=0
  function group(g){
    check(++groups<=2048&&list(g,4))
    const [c,offset,path,items]=g
    check((c===-1||clock(c))&&int(offset,0,10000000)&&list(path,2,128)&&path.length%2===0&&
      path.every(coord)&&list(items,1,20000))
    let minX=path[0],maxX=minX,minY=path[1],maxY=minY
    if(c>=0)for(let k=2;k<path.length;k+=2){
      minX=Math.min(minX,path[k]);maxX=Math.max(maxX,path[k])
      minY=Math.min(minY,path[k+1]);maxY=Math.max(maxY,path[k+1])
    }
    return {c,offset,path,minX,maxX,minY,maxY,items:items.map(item=>{
      check(++shapes<=20000&&list(item,6,130)&&item.length%2===0&&int(item[0],0,paints.length-1)&&
        int(item[1],0,2)&&(coords+=item.length-2)<=300000)
      const [paint,type,...points]=item
      check(points.every(coord))
      if(type===2){check(points.length>=6);vertices+=points.length/2}
      else check(points.length===4&&points[2]>points[0]&&points[3]>points[1])
      let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
      for(let i=0;i<points.length;i+=2){
        left=Math.min(left,points[i]);right=Math.max(right,points[i])
        top=Math.min(top,points[i+1]);bottom=Math.max(bottom,points[i+1])
      }
      return {paint,type,points,left,top,right,bottom,slot:2*(shapes-1)}
    })}
  }
  check(list(before,0,2048)&&list(after,0,2048))
  const layers=before.map(group),overlay=after.map(group)
  if(coverage)check(coverage.width&&coverage.height&&coverage.x+coverage.width<=width&&
    coverage.y+coverage.height<=height,'Invalid PV01 coverage')
  return {coverage,title,width,height,hz,clocks,paints,layers,mirror,overlay,
    cost:Object.freeze({groups,shapes,vertices,programBytes:input.length})}
}
const clamp=(x,high)=>Math.max(0,Math.min(x,high))
const triangle=(x,n)=>n-Math.abs(2*(x%n)-n)
function blend(a,b,t){
  if(!t)return a
  if(t===255)return b
  const i=255-t
  return (((a>>16)*i+(b>>16)*t+127)/255<<16)|
    ((((a>>8)&255)*i+((b>>8)&255)*t+127)/255<<8)|(((a&255)*i+(b&255)*t+127)/255|0)
}
const endian=new Uint8Array(Uint32Array.of(1).buffer)[0]
function pack(rgb){
  return endian?0xff000000|((rgb&255)<<16)|(rgb&65280)|(rgb>>16):(rgb<<8)|255
}
function unpack(n){
  return endian?((n&255)<<16)|(n&65280)|((n>>16)&255):n>>>8
}
function lower(rows,y){
  let a=0,b=rows.length
  while(a<b){
    const mid=(a+b)>>1
    if(rows[mid]<y)a=mid+1
    else b=mid
  }
  return a
}
function phaseValues(clocks,request){
  const t=time(request.sample),phases=request.phases??{}
  check(typeof phases==='object'&&!Array.isArray(phases)&&
    Object.keys(phases).every(k=>clocks.some(([name])=>name===k)),'Unknown phase')
  return clocks.map(([name,period])=>{
    if(!Object.hasOwn(phases,name))return Number(t%BigInt(period))
    const pair=phases[name]
    check(list(pair,2)&&pair.every(v=>Number.isSafeInteger(v)||typeof v==='bigint'))
    const n=BigInt(pair[0]),d=BigInt(pair[1])
    check(d>0n&&d<=maxU64&&n>=-maxU64&&n<=maxU64)
    return Number(((n%d+d)%d)*BigInt(period)/d)
  })
}
function projection(world,v,steps,reverse=false){
  const {x,y,width,height,w,h}=v
  const rows=new Int32Array(h),origins=new Int32Array(h)
  const [line,c,amp,pitch]=world.mirror??[world.height]
  let valid=0
  for(let i=0;i<h;i++){
    const j=reverse?h-1-i:i
    const gy=y+Math.floor((2*(j+v.firstRow)+1)*height/(2*v.fullHeight))
    if(reverse&&gy<line)break
    rows[i]=reverse?2*line-1-gy:gy
    origins[i]=x
    if(reverse){
      const id=Math.floor((gy-line)/pitch),n=world.clocks[c][1]
      const a=triangle(steps[c]+(Math.imul(id,31237)>>>0),n)
      const b=triangle(steps[c]+(Math.imul(id,571)>>>0),n)
      origins[i]+=Math.floor(amp*(2*a+b-1.5*n)/n)
    }
    valid++
  }
  return {rows:rows.subarray(0,valid),origins,reverse,
    scale:2*w,denominator:2*width,half:width}
}
function checkPlan(plan,limit){
  if(plan.writes>limit.writes||plan.edges>limit.edges)
    throw Object.assign(RangeError('PN01 draw budget exceeded'),{code:'PP_WORK_LIMIT'})
}
function position(path,step,n){
  const q=(step%n)*path.length/2
  const a=2*Math.floor(q/n),b=(a+2)%path.length
  return [path[a]+Math.floor((path[b]-path[a])*(q%n)/n),
    path[a+1]+Math.floor((path[b+1]-path[a+1])*(q%n)/n)]
}
// Accumulate projected x intervals once per shape, independently of height.
// Both old and new reflection origins lie within the ripple margin.
function markColumns(d,v,left,right){
  const column=x=>clamp(Math.ceil((2*(x-v.x)*v.w-v.width)/(2*v.width)),v.w)
  const lo=column(left),hi=column(right)
  if(lo<hi){d.columns[lo]++;d.columns[hi]--}
}
// Keep only the largest interior gap. Thus a pixel is composited at most
// once per span and the canvas receives at most two rectangles per call.
function strips(columns,w){
  if(!columns||w<32)return null
  let first=w,last=0,depth=0,a=0,b=0
  for(let i=0;i<w;i++){
    depth+=columns[i]
    if(!depth)continue
    if(first===w)first=i
    else if(i-last>b-a){a=last;b=i}
    last=i+1
  }
  if(first===w)return null
  if(b-a>=32)return [first,a,b,last]
  return first===0&&last===w?null:[first,last]
}
function compilePass(world,layers,projection,steps,plan,limit,free,damage){
  const {rows,reverse}=projection
  const reach=reverse?2*world.mirror[2]:0
  const {x,width,w}=plan.v
  const commands=[]
  plan.passes.push({commands,projection})
  for(const {items,c,offset,path,minX,maxX,minY,maxY} of layers){
    const n=c<0?1:world.clocks[c][1]
    const [dx,dy]=position(path,c<0?0:steps[c]+offset,n)
    const [ox,oy]=damage&&c>=0?position(path,damage.previous.steps[c]+offset,n):[dx,dy]
    const moved=ox!==dx||oy!==dy
    const sweep=free&&free[c]
    const x0=sweep?minX:dx,x1=sweep?maxX:dx,y0=sweep?minY:dy,y1=sweep?maxY:dy
    for(const shape of items){
      const {top,bottom,left,right,type,points}=shape
      // A departing shape can disappear entirely from the new command list.
      if(moved&&right+ox>x-reach&&left+ox<x+width+reach){
        const lo=lower(rows,top+oy),hi=lower(rows,bottom+oy)
        if(lo<hi)markColumns(damage,plan.v,left+ox-reach,right+ox+reach)
        damage.rows.fill(1,reverse?plan.v.h-hi:lo,reverse?plan.v.h-lo:hi)
      }
      if(right+x1<=x-reach||left+x0>=x+width+reach)continue
      const first=lower(rows,top+y0),end=lower(rows,bottom+y1)
      if(first===end)continue
      // Each position covers at most a shape height of rows, even when
      // the path crosses the whole camera. Reflection reverses the lattice.
      const lines=sweep?Math.min(end-first,Math.ceil((bottom-top)*plan.v.h/plan.v.height)):end-first
      // Even-odd polygon spans are disjoint, even on self-intersections.
      plan.writes+=lines*Math.min(w,Math.ceil((right-left)*w/width))
      plan.edges+=lines*(type===2?points.length/2:1)
      checkPlan(plan,limit)
      if(damage){
        const lo=reverse?plan.v.h-end:first,hi=reverse?plan.v.h-first:end
        const wide=type===0&&left+dx<=x-reach&&right+dx>=x+width+reach
        if(moved||damage.colors[shape.paint]!==damage.previous.colors[shape.paint]){
          markColumns(damage,plan.v,left+dx-reach,right+dx+reach)
          damage.rows.fill(1,lo,hi)
        }else if(wide&&world.paints[shape.paint][4]===255)
          damage.rows.fill(0,lo,hi)
        else if(reverse&&!wide&&damage.origins){
          let touched=false
          for(let j=first;j<end;j++){
            if(projection.origins[j]===damage.origins[j])continue
            damage.rows[plan.v.h-1-j]=1
            touched=true
          }
          if(touched&&type===0){
            // A stationary rectangle varies only at its two rippling edges.
            markColumns(damage,plan.v,left+dx-reach,left+dx+reach)
            markColumns(damage,plan.v,right+dx-reach,right+dx+reach)
          }else if(touched)markColumns(damage,plan.v,left+dx-reach,right+dx+reach)
        }
      }
      if(!free)commands.push({shape,first,end,dx,dy,fixed:c<0&&!reverse})
    }
  }
}
// Predict row costs from the already admitted commands. These weights
// only choose cuts. They never reduce the aggregate work charged above.
function splitRows(world,plan,n,previous){
  const {h,w,width}=plan.v
  check(int(n,1,Math.min(h,4)),'Invalid band count')
  const prefix=new Float64Array(h+1)
  for(const {commands,projection:{reverse}} of plan.passes){
    for(const {shape,first,end} of commands){
      const pixels=Math.min(w,Math.ceil((shape.right-shape.left)*w/width))
      const edges=shape.type===2?shape.points.length/2:1
      const cost=48+12*edges+pixels*(world.paints[shape.paint][4]===255?1:4)
      prefix[reverse?h-end:first]+=cost
      prefix[reverse?h-first:end]-=cost
    }
  }
  let cost=w,total=0
  for(let i=0;i<h;i++){
    cost+=prefix[i]
    prefix[i]=total
    total+=cost
  }
  prefix[h]=total
  const cuts=[0]
  for(let i=1;i<n;i++){
    const target=total*i/n
    let y=cuts[i-1]+1
    while(y<h-(n-i)&&prefix[y]+prefix[y+1]<2*target)y++
    cuts.push(y)
  }
  cuts.push(h)
  // Preserve the workers' cached spans and transfer buffers when moving
  // a boundary would offer only a small estimated saving.
  if(Array.isArray(previous)&&previous.length===n+1&&previous[0]===0&&previous[n]===h&&
    Array.from(previous).every((v,i)=>!i||int(v,previous[i-1]+1,h))){
    const peak=a=>Math.max(...a.slice(1).map((v,i)=>prefix[v]-prefix[a[i]]))
    if(peak(previous)<=1.15*peak(cuts))return previous.slice()
  }
  return cuts
}
function solid(pixels,lo,hi,value){
  if(hi-lo<12)for(let k=lo;k<hi;k++)pixels[k]=value
  else pixels.fill(value,lo,hi)
}
function raster(world,plan,pixels,colors,cache,dirty){
  const clip=dirty?.clip
  // parse caps polygons at 64 vertices. Keep intersections in a fixed
  // signed buffer, including negative off-camera world coordinates.
  const {w,h}=plan.v,crossings=new Int32Array(64)
  // An opaque command ends the current run of translucent commands.
  // Within a run, remember one proven uniform interval per screen row.
  const uniform=new Int32Array(3*h)
  const xmin=clip?clip[0]:0,xmax=clip?clip[1]:w
  const split=clip?.length===4
  let epoch=1
  if(dirty){
    for(let i=0;i<h;i++)if(dirty.rows[i]){
      if(clip){
        for(let k=0;k<clip.length;k+=2)pixels.fill(pack(0),i*w+clip[k],i*w+clip[k+1])
      }else pixels.fill(pack(0),i*w,(i+1)*w)
    }
  }else pixels.fill(pack(0))
  for(const {commands,projection:p} of plan.passes){
    const {rows,origins,reverse,scale,half,denominator}=p
    for(const {shape,first,end,dx,dy,fixed} of commands){
      const slot=shape.slot
      if(fixed&&cache&&cache.ranges[slot+1]){
        epoch++
        const {spans,ranges}=cache
        for(let i=ranges[slot];i<ranges[slot+1];i+=3){
          const y=Math.floor(spans[i]/w)
          if(dirty&&!dirty.rows[y])continue
          if(!clip)solid(pixels,spans[i],spans[i+1],spans[i+2])
          else for(let k=0;k<clip.length;k+=2){
            const lo=Math.max(spans[i],y*w+clip[k]),hi=Math.min(spans[i+1],y*w+clip[k+1])
            if(lo<hi)solid(pixels,lo,hi,spans[i+2])
          }
        }
        continue
      }
      const {type,points,left,right,top,bottom,paint}=shape
      const [a,b,y0,y1,alpha,clock]=world.paints[paint]
      if(alpha===255)epoch++
      const constant=colors[paint]
      const save=fixed&&cache?.building&&alpha===255&&clock<0&&cache.at<cache.spans.length
      const start=save?cache.at:0
      for(let j=first;j<end;j++){
        if(dirty&&!dirty.rows[reverse?h-1-j:j])continue
        const y=rows[j]-dy,row=(reverse?h-1-j:j)*w
        const base=origins[j]-dx
        const color=clock<0&&y0!==y1?blend(a,b,clamp(Math.floor(255*(y-y0)/(y1-y0)),255)):constant
        let count=2
        if(type===2){
          count=0
          for(let k=0,prior=points.length-2;k<points.length;prior=k,k+=2){
            const ay=points[prior+1],by=points[k+1]
            if((ay<=y)===(by<=y))continue
            crossings[count++]=points[prior]+Math.ceil((points[k]-points[prior])*(y-ay)/(by-ay))
          }
          if(count===2){
            if(crossings[0]>crossings[1]){
              const old=crossings[0];crossings[0]=crossings[1];crossings[1]=old
            }
          }else if(count>2)crossings.subarray(0,count).sort()
        }else if(type===1){
          const h2=bottom-top,v=2*y-top-bottom+1
          const d=(right-left)*Math.sqrt(1-(v/h2)**2)
          crossings[0]=Math.ceil((left+right-d-1)/2)
          crossings[1]=Math.ceil((left+right+d-1)/2)
        }else{
          crossings[0]=left;crossings[1]=right
        }
        // A span that reaches across the gap gets one extra iteration.
        // Keep ordinary and full-width draws on a single span loop.
        for(let i=0,second=false;i<count;){
          const lo=Math.max(second?clip[2]:xmin,Math.ceil(((crossings[i]-base)*scale-half)/denominator))
          const stop=Math.ceil(((crossings[i+1]-base)*scale-half)/denominator)
          const hi=Math.min(second?clip[3]:xmax,stop)
          second=split&&!second&&stop>clip[2]
          if(!second)i+=2
          if(hi<=lo)continue
          if(alpha===255){
            const value=pack(color)
            solid(pixels,row+lo,row+hi,value)
            if(save&&cache.at<cache.spans.length){
              cache.spans[cache.at++]=row+lo
              cache.spans[cache.at++]=row+hi
              cache.spans[cache.at++]=value
            }
          }else{
            const index=3*(reverse?h-1-j:j)
            if(uniform[index]===epoch&&lo>=uniform[index+1]&&hi<=uniform[index+2]){
              solid(pixels,row+lo,row+hi,pack(blend(unpack(pixels[row+lo]),color,alpha)))
            }else{
              let prior=-1,result=0,flat=true
              for(let k=row+lo;k<row+hi;k++){
                const src=pixels[k]
                if(src!==prior){
                  if(prior!==-1)flat=false
                  prior=src
                  result=pack(blend(unpack(src),color,alpha))
                }
                pixels[k]=result
              }
              if(!flat){uniform[index]=0;continue}
            }
            uniform[index]=epoch
            uniform[index+1]=lo
            uniform[index+2]=hi
          }
        }
      }
      // Never replay a partial shape, even when the last span just fits.
      if(save&&cache.at<cache.spans.length){
        cache.ranges[slot]=start
        cache.ranges[slot+1]=cache.at
      }
    }
  }
  if(cache)cache.building=false
}
// The dependency set is independent of sample. Include the whole path so
// a shape outside the crop can enter it later. The second pass reads from
// above the mirror line and can reach sideways by up to 1.5 amplitudes.
function dependencies(world,v){
  const paths=[],paints=new Set()
  let ripple=-1
  const normal=projection(world,v,[])
  const mirror=world.mirror&&projection(world,v,world.clocks.map(()=>0),true)
  const hit=(p,l,t,r,b,reach)=>{
    if(lower(p.rows,t)===lower(p.rows,b))return false
    const column=x=>clamp(Math.ceil(((x-v.x)*p.scale-p.half)/p.denominator),v.w)
    return column(l-reach)<column(r+reach)
  }
  function visit(groups,reflected){
    for(const g of groups){
      const {c,minX,maxX,minY,maxY}=g
      let visible=false
      for(const {left,top,right,bottom,paint} of g.items){
        const l=left+minX,t=top+minY,r=right+maxX,b=bottom+maxY
        const seen=reflected&&mirror&&hit(mirror,l,t,r,b,Math.ceil(1.5*world.mirror[2]))
        if(seen&&world.mirror[2])ripple=world.mirror[1]
        if(!seen&&!hit(normal,l,t,r,b,0))continue
        visible=true
        const [a,z,,,,clock]=world.paints[paint]
        if(clock>=0&&a!==z)paints.add(paint)
      }
      if(visible&&c>=0&&(minX!==maxX||minY!==maxY))paths.push(g)
    }
  }
  visit(world.layers,true)
  visit(world.overlay,false)
  return {paths,paints,ripple}
}
// Within a straight segment each rounded coordinate is monotone. Stop at
// the next knot even if it might hold the same value after rounding.
function firstStep(end,held){
  let lo=1,hi=end
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2)
    if(held(mid))lo=mid+1
    else hi=mid
  }
  return lo
}
function deadline(world,deps,steps,request,t){
  const free=c=>c>=0&&world.clocks[c][1]>1&&!Object.hasOwn(request.phases??{},world.clocks[c][0])
  if(free(deps.ripple))return t+1n
  let delta=Infinity
  for(const {path,c,offset} of deps.paths){
    if(!free(c))continue
    const n=world.clocks[c][1],count=path.length/2
    const q=((steps[c]+offset)%n)*count
    const a=2*Math.floor(q/n),b=(a+2)%path.length
    const dx=path[b]-path[a],dy=path[b+1]-path[a+1],u=q%n
    const x=Math.floor(dx*u/n),y=Math.floor(dy*u/n)
    delta=Math.min(delta,firstStep(Math.ceil((n-u)/count),i=>
      Math.floor(dx*(u+i*count)/n)===x&&Math.floor(dy*(u+i*count)/n)===y))
    if(delta===1)return t+1n
  }
  for(const paint of deps.paints){
    const [a,b,,,,c,offset]=world.paints[paint]
    if(!free(c))continue
    const n=world.clocks[c][1],u=(steps[c]+offset)%n
    const end=u*2<n?Math.ceil(n/2):n
    const color=i=>blend(a,b,Math.floor(255*triangle(i,n)/n))
    const old=color(u)
    delta=Math.min(delta,firstStep(end-u,i=>color(u+i)===old))
    if(delta===1)return t+1n
  }
  return delta===Infinity||BigInt(delta)>maxU64-t?null:t+BigInt(delta)
}
export function openPanorama(bytes,limits={}){
  const world=parse(bytes,limits)
  const {width,height,title,hz,clocks,cost}=world
  const {coverage}=world
  const info=Object.freeze({...(coverage?{coverage}:{}),width,height,title,hz,cost,profile:'spatial',renderer:'panorama',format:'PN01',
    clocks:Object.freeze(clocks.map(([name])=>name)),clockCount:clocks.length})
  const budget={writes:bounded(limits.maxSourceWrites,320000000),edges:bounded(limits.maxEdges,12000000)}
  const maxPixels=bounded(limits.maxPixels,3440*1440)
  const cacheBytes=limits.maxSpanCacheBytes??1048576
  check(int(cacheBytes,0,Number.MAX_SAFE_INTEGER),'Invalid span cache limit')
  let closed=false
  return Object.freeze({info,close(){closed=true},
    async createRenderer({canvas,resize=false,spanCacheBytes=cacheBytes}={}){
      check(int(spanCacheBytes,0,cacheBytes),'Invalid renderer span cache limit')
      const capacity=Math.min(65536,Math.floor((spanCacheBytes-8*cost.shapes)/12))
      check(!closed,'Scene closed')
      const ctx=canvas?.getContext('2d',{alpha:false})
      check(!canvas||ctx,'Expected 2D canvas')
      let image,scratch,previous,dead=false
      let cached,dependenciesForView,priorView,cache
      function camera(request){
        check(!dead,'Renderer closed')
        check(request.palette===undefined,'Palette changes unsupported')
        const {x=0,y=0,width:vw=width,height:vh=height}=request.viewport??{}
        const w=request.outputWidth??canvas?.width??vw,h=request.outputHeight??canvas?.height??vh
        check(int(x,0,width)&&int(y,0,height)&&int(vw,1,width-x)&&int(vh,1,height-y)&&
          int(w,1,3440)&&int(h,1,1440)&&w*h<=maxPixels&&(!canvas||resize||w===canvas.width&&h===canvas.height),'Invalid viewport or output')
        if(coverage)check(x>=coverage.x&&y>=coverage.y&&x+vw<=coverage.x+coverage.width&&
          y+vh<=coverage.y+coverage.height,'Outside PV01 coverage')
        return {x,y,width:vw,height:vh,w,h,firstRow:0,fullHeight:h}
      }
      function prepare(request,band,free,retain=false){
        const v=camera(request),steps=phaseValues(clocks,request)
        if(band){
          check(!ctx&&int(band.start,0,v.h-1)&&int(band.count,1,v.h-band.start),'Invalid row range')
          v.firstRow=band.start
          v.h=band.count
        }
        const {w,h}=v
        const plan={v,passes:[],writes:w*h,edges:0}
        checkPlan(plan,budget)
        const colors=free?null:world.paints.map(([a,b,,,alpha,c,offset])=>c<0?a:
          blend(a,b,Math.floor(255*triangle(steps[c]+offset,clocks[c][1])/clocks[c][1])))
        const normal=projection(world,v,steps)
        const mirror=world.mirror&&projection(world,v,steps,true)
        const same=retain&&previous&&(!ctx||canvas.width===w&&canvas.height===h)&&
          Object.keys(v).every(k=>v[k]===previous.v[k])
        // Dense adjacent playback periodically retries damage tracking.
        // Changes to the camera, phases or seek direction cancel the hint.
        const sample=retain&&!Object.keys(request.phases??{}).length?time(request.sample):null
        const direct=same&&sample!==null&&previous.sample!==null&&sample===previous.sample+1n?
          previous.direct:0
        const damage=same&&!direct?
          {previous,colors,columns:new Int32Array(w+1),rows:new Uint8Array(h),origins:mirror&&steps[world.mirror[1]]!==previous.steps[world.mirror[1]]?previous.origins:null}:null
        compilePass(world,world.layers,normal,steps,plan,budget,free,damage)
        if(mirror)compilePass(world,world.layers,mirror,steps,plan,budget,free,damage)
        compilePass(world,world.overlay,normal,steps,plan,budget,free,damage)
        return {plan,colors,dirty:damage,state:retain?{v,steps,colors,origins:mirror?.origins,sample,direct:Math.max(0,direct-1)}:null}
      }
      function paint(plan,colors,dst,dirty,retain=false){
        const {w,h}=plan.v
        previous=null
        // Cache only static opaque spans after admitting a complete frame.
        // Replay them in the same order as the live commands.
        const movedView=!priorView||Object.keys(plan.v).some(k=>priorView[k]!==plan.v[k])
        if(movedView){
          priorView=plan.v
          cache=null
        }
        // Never populate the span cache from a partially recomposed shape.
        if(!dirty&&!cache&&capacity>0&&plan.edges>=10000&&(retain||!movedView)){
          cache={building:true,ranges:new Uint32Array(2*cost.shapes),at:0,
            spans:new Uint32Array(3*Math.min(capacity,plan.edges))}
        }
        raster(world,plan,new Uint32Array(dst.buffer,dst.byteOffset,w*h),colors,cache,dirty)
      }
      return Object.freeze({
        close(){dead=true;previous=image=scratch=cached=dependenciesForView=priorView=cache=null},
        events(){check(!dead,'Renderer closed');return []},
        nextChange(r={}){
          check(!dead,'Renderer closed')
          const t=time(r.sample),steps=phaseValues(clocks,r)
          if(t===maxU64||clocks.every(([k,n])=>n===1||Object.hasOwn(r.phases??{},k))){
            if(coverage)camera(r)
            return null
          }
          const v=camera(r)
          if(!cached||Object.keys(v).some(k=>cached[k]!==v[k])){
            dependenciesForView=dependencies(world,v)
            cached=v
          }
          return deadline(world,dependenciesForView,steps,r,t)
        },
        planBands(r,n,previous){
          return splitRows(world,prepare(r).plan,n,previous)
        },
        playback(r={}){
          const free=clocks.map(([name,period])=>period>1&&!Object.hasOwn(r.phases??{},name))
          const {plan:{writes,edges}}=prepare(r,null,free)
          return {writes,edges}
        },
        estimate(r={}){
          const {plan:{writes,edges}}=prepare(r)
          return {writes,edges}
        },
        // A band keeps the pixel centres of the full destination, including
        // reflected rows. The parallel host preflights the aggregate request.
        drawRows(r,start,count,dst){
          const {plan,colors}=prepare(r,{start,count})
          check(dst instanceof Uint8ClampedArray&&dst.byteOffset%4===0&&
            dst.length===plan.v.w*count*4,'Invalid band output')
          paint(plan,colors,dst)
        },
        invalidate(){previous=null},
        updatePanorama(r={}){return render(r,undefined,true)},
        draw(r={},target){return render(r,target,false)}
      })
      function render(r,target,retain){
        const {plan,colors,state,dirty}=prepare(r,null,null,retain)
        const {w,h}=plan.v,n=w*h*4
        if(target!==undefined)check((target instanceof Uint8Array||target instanceof Uint8ClampedArray)&&target.length>=n,'Invalid output buffer')
        // Keep the destination local. A later draw may only reuse our own scratch.
        if(!ctx&&target&&target.byteOffset%4===0){
          paint(plan,colors,target)
          return target
        }
        if(ctx&&(!image||image.width!==w||image.height!==h))image=ctx.createImageData(w,h)
        if(!image&&(!scratch||scratch.length!==n))scratch=new Uint8ClampedArray(n)
        const dst=image?.data??scratch
        const rowsDrawn=dirty?dirty.rows.reduce((a,b)=>a+b,0):h
        const clip=dirty&&rowsDrawn?strips(dirty.columns,w):null
        if(dirty)dirty.clip=clip
        const pixelsDrawn=rowsDrawn*(clip?clip[1]-clip[0]+(clip.length===4?clip[3]-clip[2]:0):w)
        if(dirty&&state.sample!==null&&pixelsDrawn*10>=w*h*9)state.direct=15
        if(rowsDrawn)paint(plan,colors,dst,pixelsDrawn===w*h?null:dirty,retain)
        if(ctx){
          // Shrink before growing so a rotation cannot exceed the pixel budget.
          if(canvas.height>h)canvas.height=h
          if(canvas.width!==w)canvas.width=w
          if(canvas.height!==h)canvas.height=h
          if(!dirty)ctx.putImageData(image,0,0)
          else if(rowsDrawn){
            const first=dirty.rows.indexOf(1),height=dirty.rows.lastIndexOf(1)-first+1
            if(!clip)ctx.putImageData(image,0,0,0,first,w,height)
            else for(let k=0;k<clip.length;k+=2)
              ctx.putImageData(image,0,0,clip[k],first,clip[k+1]-clip[k],height)
          }
        }
        if(target)target.set(dst)
        if(retain){
          previous=state
          return {pixels:dst,rowsDrawn,pixelsDrawn}
        }
        return target??dst
      }
    }
  })
}
