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
  check(input instanceof Uint8Array&&input.length>=6&&input.length<=bounded(limits.maxBytes,maxBytes)&&
    input.length<=bounded(limits.maxDecodedBytes,maxBytes),'PN01 byte limit')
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
    return {c,offset,path,items:items.map(item=>{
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
      return {paint,type,points,left,top,right,bottom}
    })}
  }
  check(list(before,0,2048)&&list(after,0,2048))
  const layers=before.map(group),overlay=after.map(group)
  return {title,width,height,hz,clocks,paints,layers,mirror,overlay,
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
    const gy=y+Math.floor((2*j+1)*height/(2*h))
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
function compilePass(world,layers,projection,steps,plan,limit){
  const {rows,reverse}=projection
  const reach=reverse?2*world.mirror[2]:0
  const {x,width,w}=plan.v
  const commands=[]
  plan.passes.push({commands,projection})
  for(const {items,c,offset,path} of layers){
    const n=c<0?1:world.clocks[c][1]
    const q=c<0?0:((steps[c]+offset)%n)*path.length/2
    const a=2*Math.floor(q/n),b=(a+2)%path.length
    const dx=path[a]+Math.floor((path[b]-path[a])*(q%n)/n)
    const dy=path[a+1]+Math.floor((path[b+1]-path[a+1])*(q%n)/n)
    for(const shape of items){
      const {top,bottom,left,right,type,points}=shape
      if(right+dx<=x-reach||left+dx>=x+width+reach)continue
      const first=lower(rows,top+dy),end=lower(rows,bottom+dy)
      if(first===end)continue
      const lines=end-first
      // Even-odd polygon spans are disjoint, even on self-intersections.
      plan.writes+=lines*Math.min(w,Math.ceil((right-left)*w/width))
      plan.edges+=lines*(type===2?points.length/2:1)
      check(plan.writes<=limit.writes&&plan.edges<=limit.edges,'PN01 draw budget exceeded')
      commands.push({shape,first,end,dx,dy})
    }
  }
}
function raster(world,plan,pixels,colors){
  const {w,h}=plan.v,crossings=[]
  pixels.fill(pack(0))
  for(const {commands,projection:p} of plan.passes){
    const {rows,origins,reverse,scale,half,denominator}=p
    for(const {shape,first,end,dx,dy} of commands){
      const {type,points,left,right,top,bottom,paint}=shape
      const [a,b,y0,y1,alpha,clock]=world.paints[paint]
      const constant=colors[paint]
      for(let j=first;j<end;j++){
        const y=rows[j]-dy,row=(reverse?h-1-j:j)*w
        const base=origins[j]-dx
        const color=clock<0&&y0!==y1?blend(a,b,clamp(Math.floor(255*(y-y0)/(y1-y0)),255)):constant
        if(type===2){
          crossings.length=0
          for(let k=0,prior=points.length-2;k<points.length;prior=k,k+=2){
            const ay=points[prior+1],by=points[k+1]
            if((ay<=y)===(by<=y))continue
            crossings.push(points[prior]+Math.ceil((points[k]-points[prior])*(y-ay)/(by-ay)))
          }
          if(crossings.length===2){
            if(crossings[0]>crossings[1]){
              const old=crossings[0];crossings[0]=crossings[1];crossings[1]=old
            }
          }else if(crossings.length>2)crossings.sort((l,r)=>l-r)
        }else if(type===1){
          const h2=bottom-top,v=2*y-top-bottom+1
          const d=(right-left)*Math.sqrt(1-(v/h2)**2)
          crossings.length=2
          crossings[0]=Math.ceil((left+right-d-1)/2)
          crossings[1]=Math.ceil((left+right+d-1)/2)
        }else{
          crossings.length=2
          crossings[0]=left;crossings[1]=right
        }
        for(let i=0;i<crossings.length;i+=2){
          const lo=clamp(Math.ceil(((crossings[i]-base)*scale-half)/denominator),w)
          const hi=clamp(Math.ceil(((crossings[i+1]-base)*scale-half)/denominator),w)
          if(hi<=lo)continue
          if(alpha===255)pixels.fill(pack(color),row+lo,row+hi)
          else{
            // Flat colour runs often span hundreds of samples in a close view.
            // Reuse a blend only for an identical destination in this span.
            let prior=-1,result=0
            for(let k=row+lo;k<row+hi;k++){
              const src=pixels[k]
              if(src!==prior){prior=src;result=pack(blend(unpack(src),color,alpha))}
              pixels[k]=result
            }
          }
        }
      }
    }
  }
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
      const {path,c}=g
      let minX=path[0],maxX=minX,minY=path[1],maxY=minY
      if(c>=0)for(let k=2;k<path.length;k+=2){
        minX=Math.min(minX,path[k]);maxX=Math.max(maxX,path[k])
        minY=Math.min(minY,path[k+1]);maxY=Math.max(maxY,path[k+1])
      }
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
  const info=Object.freeze({width,height,title,hz,cost,profile:'spatial',renderer:'panorama',format:'PN01',
    clocks:Object.freeze(clocks.map(([name])=>name)),clockCount:clocks.length})
  const budget={writes:bounded(limits.maxSourceWrites,320000000),edges:bounded(limits.maxEdges,12000000)}
  const maxPixels=bounded(limits.maxPixels,3440*1440)
  let closed=false
  return Object.freeze({info,close(){closed=true},
    async createRenderer({canvas}={}){
      check(!closed,'Scene closed')
      const ctx=canvas?.getContext('2d',{alpha:false})
      check(!canvas||ctx,'Expected 2D canvas')
      let image,scratch,dead=false
      let cached,dependenciesForView
      function camera(request){
        check(!dead,'Renderer closed')
        check(request.palette===undefined,'Palette changes unsupported')
        const {x=0,y=0,width:vw=width,height:vh=height}=request.viewport??{}
        const w=request.outputWidth??canvas?.width??vw,h=request.outputHeight??canvas?.height??vh
        check(int(x,0,width)&&int(y,0,height)&&int(vw,1,width-x)&&int(vh,1,height-y)&&
          int(w,1,3440)&&int(h,1,1440)&&w*h<=maxPixels&&(!canvas||w===canvas.width&&h===canvas.height),'Invalid viewport or output')
        return {x,y,width:vw,height:vh,w,h}
      }
      function prepare(request){
        const v=camera(request),{w,h}=v,steps=phaseValues(clocks,request)
        const plan={v,passes:[],writes:w*h,edges:0}
        check(plan.writes<=budget.writes,'PN01 draw budget exceeded')
        const normal=projection(world,v,steps)
        compilePass(world,world.layers,normal,steps,plan,budget)
        if(world.mirror)compilePass(world,world.layers,projection(world,v,steps,true),steps,plan,budget)
        compilePass(world,world.overlay,normal,steps,plan,budget)
        return {plan,steps}
      }
      return Object.freeze({
        close(){dead=true;image=scratch=cached=dependenciesForView=null},
        events(){check(!dead,'Renderer closed');return []},
        nextChange(r={}){
          check(!dead,'Renderer closed')
          const t=time(r.sample),steps=phaseValues(clocks,r)
          if(t===maxU64||clocks.every(([k,n])=>n===1||Object.hasOwn(r.phases??{},k)))return null
          const v=camera(r)
          if(!cached||Object.keys(v).some(k=>cached[k]!==v[k])){
            dependenciesForView=dependencies(world,v)
            cached=v
          }
          return deadline(world,dependenciesForView,steps,r,t)
        },
        estimate(r={}){
          const {plan:{writes,edges}}=prepare(r)
          return {writes,edges}
        },
        draw(r={},target){
          const {plan,steps}=prepare(r)
          const {w,h}=plan.v,n=w*h*4
          if(target!==undefined)check((target instanceof Uint8Array||target instanceof Uint8ClampedArray)&&target.length>=n,'Invalid output buffer')
          if(ctx&&(!image||image.width!==w||image.height!==h))image=ctx.createImageData(w,h)
          if(!image&&(!scratch||scratch.length!==n))scratch=new Uint8ClampedArray(n)
          const dst=image?.data??scratch
          const colors=world.paints.map(([a,b,,,alpha,c,offset])=>c<0?a:
            blend(a,b,Math.floor(255*triangle(steps[c]+offset,clocks[c][1])/clocks[c][1])))
          raster(world,plan,new Uint32Array(dst.buffer,dst.byteOffset,w*h),colors)
          if(ctx)ctx.putImageData(image,0,0)
          if(target)target.set(dst)
          return target??dst
        }
      })
    }
  })
}
