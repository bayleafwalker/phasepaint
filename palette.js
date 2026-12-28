// The host owns the pixel surface and the scatter kernel. A scene owns the
// colour score and the order of its layers. No previous frame is sampled.
function compile(ctx,id,engine) {
  const patches=[]
  const clamp=new Uint8ClampedArray(4)
  const word=new Uint32Array(clamp.buffer)
  const tau=Math.PI*2
  function tint(r,g,b,phase,strength) {
    const d=Math.round(strength*Math.sin(tau*phase))
    return [r+d,g+d*.85,b+d*.38]
  }
  // Bank width stays sixteen. Precompute intermediate palettes for slow
  // changes, keeping interpolation out of the scatter loop.
  function patch(rect,period,select,color=tint,substeps=1,refresh=false) {
    const [x,y,w,h]=rect
    if(!Number.isInteger(period) || period<=0 || 384%period ||
       !Number.isInteger(substeps) || substeps<1 || substeps>24)
      throw Error('Invalid cycle length')
    const image=ctx.getImageData(x,y,w,h)
    const bytes=image.data, pixels=new Uint32Array(bytes.buffer)
    const offsets=new Uint32Array(pixels.length), phases=new Uint32Array(pixels.length), banks=new Map()
    let count=0
    const colors=Array.from({length:substeps},()=>[])
    for(let i=0;i<pixels.length;i++){
      const r=bytes[i*4],g=bytes[i*4+1],b=bytes[i*4+2]
      const hit=select(x+i%w,y+Math.floor(i/w),r,g,b)
      if(!hit)continue
      const [phase,amount]=hit
      // A selector may replace several source colours with one canonical
      // ink. Its colour function must then ignore the old RGB values.
      const key=(hit[2]??pixels[i])*256+amount
      if(!banks.has(key)){
        banks.set(key,colors[0].length)
        for(let j=0;j<16;j++)for(let f=0;f<substeps;f++){
          clamp.set(color(r,g,b,(j+f/substeps)/16,amount))
          clamp[3]=255
          colors[f].push(word[0])
        }
      }
      offsets[count]=i
      phases[count++]=banks.get(key)+(Math.floor(phase)&15)
    }
    const ramps=colors.map(a=>Uint32Array.from(a))
    const ramp=ramps[0].slice()
    const p={x,y,image,buffers:[pixels,offsets.slice(0,count),phases.slice(0,count),ramp]}
    patches.push(p)
    if(!engine.memory)p.run=step=>{
      for(let i=0;i<count;i++){
        const k=phases[i]
        pixels[offsets[i]]=ramp[(k&~15)+((k+step)&15)]
      }
    }
    return tick=>{
      const slot=Math.floor((tick%period)*16*substeps/period)
      if(refresh || p.previous!==slot){
        if(substeps>1)p.buffers[3].set(ramps[slot%substeps])
        p.run(Math.floor(slot/substeps))
        ctx.putImageData(p.image,x,y)
        p.previous=slot
      }
      return p.image
    }
  }

  const render=score(ctx,id,patch,tint,tau)
  validate(patches)
  bind(engine,patches)
  return render
}

// Compose from the immutable sky each tick. Integer source-over keeps crossings
// independent of host colour management and path history.
function blendAt(dst,src,x,y,opacity) {
  const a=src.data, b=dst.data
  for(let row=Math.max(0,-y);row<Math.min(src.height,dst.height-y);row++){
    const start=Math.max(0,-x), end=Math.min(src.width,dst.width-x)
    let i=4*(row*src.width+start), j=4*((row+y)*dst.width+x+start)
    for(let col=start;col<end;col++,i+=4,j+=4){
      if(!a[i+3])continue
      // For 0..65025, rounded division by 255 is exact with this fixed-point multiplier.
      const k=((a[i+3]*opacity+128)*257)>>>16, q=255-k
      b[j+0]=((a[i+0]*k+b[j+0]*q+128)*257)>>>16
      b[j+1]=((a[i+1]*k+b[j+1]*q+128)*257)>>>16
      b[j+2]=((a[i+2]*k+b[j+2]*q+128)*257)>>>16
    }
  }
}

// Quantise a motion field into shared trajectories and horizontal spans.
// Each sample reads the freshly coloured source. Never feed last tick back.
function drift(ctx,rect,choose,trajectory) {
  const [x,y,w,h]=rect, base=ctx.getImageData(x,y,w,h)
  const groups=new Map(), curves=[], spans=[]
  for(let row=0;row<h;row++){
    let last=-1
    for(let col=0;col<w;col++){
      const i=row*w+col
      const key=choose(x+col,y+row,base.data,i*4)
      if(key==null){last=-1;continue}
      if(!groups.has(key)){
        groups.set(key,curves.length)
        const path=new Int32Array(384)
        let l=0,r=0,u=0,d=0
        for(let t=0;t<384;t++){
          const [a,b]=trajectory(key,t)
          const dx=Math.round(a),dy=Math.round(b)
          l=Math.min(l,dx);r=Math.max(r,dx);u=Math.min(u,dy);d=Math.max(d,dy)
          path[t]=dy*w+dx
        }
        curves.push({l,r,u,d,path})
      }
      const k=groups.get(key), {l,r,u,d}=curves[k]
      if(col+l<0 || col+r>=w || row+u<0 || row+d>=h){last=-1;continue}
      if(last===k)spans[spans.length-2]++
      else spans.push(i,1,k)
      last=k
    }
  }
  ctx.recordDrift?.(rect,curves,spans,base)
  const target=new Uint32Array(base.data.buffer)
  return (image,t)=>{
    const source=new Uint32Array(image.data.buffer,image.data.byteOffset,image.data.byteLength/4)
    target.set(source)
    for(let j=0;j<spans.length;j+=3){
      const offset=curves[spans[j+2]].path[t%384]
      if(offset){
        const end=spans[j]+spans[j+1]
        for(let i=spans[j];i<end;i++)target[i]=source[i+offset]
      }
    }
    ctx.putImageData(base,x,y)
    return base
  }
}
