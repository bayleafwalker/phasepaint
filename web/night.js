// One 16 × 16 Phasepaint patch. Each row has its own phase and speed.
// One call to the original scatter kernel updates all the animated inks.
function inks(engine){
  const stops=[
    ['6a548c','f8bbbc'],['875260','ffbb58'],['ffb547','ffffbf'],['4c456f','aebce0'],
    ['743133','fc7841'],['388b9e','b8e3cc'],['bc5851','ffda7c'],['451c39','ed6655'],
    ['121c36','2f4d75'],['1c3455','4184a0'],['325771','7ec3ca'],['8d4760','f8916a'],
    ['dd6550','fff4a8'],['703649','c14d3c'],['e09862','fff3b1'],['524465','f6b48c']
  ]
  const speeds=[7,5,11,3,13,5,3,6,1,2,3,4,7,5,2,1]
  const bytes=new Uint8ClampedArray(1024)
  const pixels=new Uint32Array(bytes.buffer),offsets=Uint32Array.from(pixels.keys()),keys=offsets.slice()
  const ramp=new Uint32Array(256)
  const tables=Array.from({length:360},(_,t)=>{
    const data=new Uint8ClampedArray(1024)
    for(let i=0;i<256;i++){
      const row=i>>4
      const u=.5-.5*Math.cos(Math.PI*2*((i&15)+t*speeds[row]/360)/16)
      for(let j=0;j<3;j++){
        const [a,b]=stops[row].map(hex=>parseInt(hex.slice(j*2,j*2+2),16))
        data[i*4+j]=a+(b-a)*u
      }
      data[i*4+3]=255
    }
    return new Uint32Array(data.buffer)
  })
  const p={x:0,y:0,image:new ImageData(bytes,16),buffers:[pixels,offsets,keys,ramp]}
  p.run=step=>{for(let i=0;i<256;i++)pixels[i]=ramp[(keys[i]&~15)+((keys[i]+step)&15)]}
  validate([p])
  bind(engine,[p])
  return t=>{
    const step=Math.floor(t/360)
    const table=tables[t%360]
    for(let i=0;i<256;i++)p.buffers[3][i]=table[(i&~15)+((i+step*(speeds[i>>4]-1))&15)]
    p.run(step&15)
    return p.image.data
  }
}

function renderer(gl,source,rotate){
  const pass=viewportPass(gl,source)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,16,16)
  const time=pass.location('time'),drift=pass.location('drift'),evening=pass.location('dusk')
  const palette=gl.getParameter(gl.TEXTURE_BINDING_2D)
  const limit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS))
  let cache=null
  function discard(){
    if(!cache)return
    gl.deleteFramebuffer(cache.buffer)
    gl.deleteTexture(cache.texture)
    cache=null
  }
  function allocate(w,h){
    const texture=gl.createTexture(),buffer=gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h)
    gl.bindTexture(gl.TEXTURE_2D,palette)
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0)
    cache={texture,buffer,w,h}
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)discard()
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  function draw(t,x,y,s,offset,w,h,pad,stats,width=Math.round(3440*s),height=Math.round(1440*s),dusk=0){
    gl.uniform1f(evening,dusk/65535)
    pass.view(x,y,width,height,w,h,pad)
    gl.uniform1i(drift,offset)
    gl.uniform1f(time,(t%5760)/5760)
    const start=stats&&performance.now()
    const bytes=rotate(t)
    const ready=stats&&performance.now()
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,16,16,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    if(stats){
      stats.palette+=ready-start
      stats.upload+=performance.now()-ready
      stats.pixels+=(w+2*pad)*(h+2*pad)
    }
    pass.submit()
  }
  function paint(t,x,y,s,offset,held,stats){
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
    const pad=Math.min(96,Math.floor(Math.min(w,h)/6))
    if(!held||s===20||!pad||Math.max(w,h)+2*pad>limit){
      discard()
      draw(t,x,y,s,offset,w,h,0,stats)
      return
    }
    // A held frame has no moving dependencies. Reuse only exact sample lattices.
    if(cache&&(cache.w!==w+2*pad||cache.h!==h+2*pad))discard()
    if(!cache)allocate(w+2*pad,h+2*pad)
    if(!cache)return draw(t,x,y,s,offset,w,h,0,stats)
    let dx=(x-cache.x)*w/(3440*s),dy=(cache.y-y)*h/(1440*s)
    if(cache.t!==t||cache.s!==s||!Number.isInteger(dx)||!Number.isInteger(dy)||
       Math.max(Math.abs(dx),Math.abs(dy))>pad){
      gl.bindFramebuffer(gl.FRAMEBUFFER,cache.buffer)
      draw(t,x,y,s,offset,w,h,pad,stats)
      Object.assign(cache,{x,y,t,s})
      dx=dy=0
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
    }else{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,cache.buffer)
      if(stats)stats.hits++
    }
    // Initialize the discarded default buffer before a cache-only blit (Chromium).
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blitFramebuffer(pad+dx,pad+dy,pad+dx+w,pad+dy+h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
  }
  // The benchmark deliberately controls its own viewport and scissor.
  function render(t,x=0,y=0,s=20,offset=0,w=3440,h=1440){
    draw(t,x,y,s,offset,w,h,0,null)
  }
  function region(t,{x,y,width,height,w,h,dusk=0},offset){
    draw(t,x,y,0,offset,w,h,0,null,width,height,dusk)
  }
  return {paint,render,region,discard,get bytes(){return cache?cache.w*cache.h*4:0}}
}
