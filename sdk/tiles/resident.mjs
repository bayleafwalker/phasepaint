// Display already validated LFB1 spans. Each view retains one immutable
// program buffer and an optional editable ground texture on the GPU.
const vertex=`#version 300 es
precision highp int;
layout(location=0) in vec2 corner;
layout(location=1) in uvec2 run;
uniform vec2 size;
uniform ivec2 outputSize;
uniform bool compact;
uniform bool base;
void main(){
  vec2 p=corner;
  if(!base){
    vec2 start=compact?vec2(run.x&2047u,(run.x>>11)&1023u):vec2(run.x%1720u,run.x/1720u);
    uint length=compact?run.x>>21:run.y-run.x;
    ivec2 edge=ivec2(start+corner*vec2(length,1.));
    // First output centre on or beyond each source edge. A thin span
    // can collapse entirely. The adjacent span shares the same boundary.
    ivec2 src=ivec2(size);
    p=outputSize==src?vec2(edge)/size:
      vec2((2*edge*outputSize+src-1)/(2*src))/vec2(outputSize);
  }
  gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D plate;
uniform ivec2 top;
uniform ivec2 outputSize;
uniform vec2 size;
uniform bool base;
uniform uint ink;
uniform bool indexed;
uniform uint palette[65];
out vec4 color;
void main(){
  if(base){
    ivec2 at=ivec2(int(gl_FragCoord.x)-top.x,top.y-1-int(gl_FragCoord.y));
    if(outputSize!=ivec2(size))at=((2*at+1)*ivec2(size))/(2*outputSize);
    vec4 pixel=texelFetch(plate,at,0);
    if(!indexed){color=pixel;return;}
    uint c=palette[int(pixel.r*255.+0.5)];
    color=vec4(uvec4(c,c>>8,c>>16,c>>24)&255u)/255.;
  }else color=vec4(uvec4(ink,ink>>8,ink>>16,ink>>24)&255u)/255.;
}`

export function resident(canvas,tiles,{limit=192*1024*1024,avoidSoftware=false,indexedBase=false,compact=false}={}){
  if(!Number.isSafeInteger(limit)||limit<0||!tiles.length)throw RangeError('Invalid resident budget')
  const sources=tiles.map(t=>t.renderer.spanSource())
  const {width:w,height:h}=sources[0]
  const width=canvas.width,height=canvas.height
  const cols=width/w,rows=height/h
  let dw=w,dh=h
  if(width%w||height%h||width/w*height/h!==tiles.length||
    sources.some(s=>s.width!==w||s.height!==h))throw RangeError('Incorrect resident grid')
  // Reserve before allocating. A cache replaces the leading program
  // bytes with one index per source pixel. Ground edits stay on RGBA.
  const layouts=sources.map(source=>{
    const fixed=indexedBase&&source.foundation
    const skip=fixed?fixed.skipBytes:0
    const vertices=compact?source.vertexPlan(fixed?fixed.layers:0):null
    const bytes=(vertices?.bytes??source.bytes-skip)+(source.ground?w*h*4:fixed?w*h:0)
    return {source,fixed,skip,vertices,bytes}
  })
  const bytes=layouts.reduce((sum,l)=>sum+l.bytes,32)
  if(bytes>limit)throw RangeError('Resident geometry exceeds GPU budget')
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true,depth:false})
  if(!gl||gl.drawingBufferWidth!==width||gl.drawingBufferHeight!==height)
    throw Error('WebGL2 surface unavailable')
  if(avoidSoftware){
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    const name=debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
    if(!name||/swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(name))
      throw Error('Software or unidentified GPU')
  }
  const program=gl.createProgram()
  const buffers=[],textures=[],views=[]
  let closed=false
  function close(){
    if(closed)return
    closed=true
    gl.useProgram(null)
    for(const b of buffers)gl.deleteBuffer(b)
    for(const t of textures)gl.deleteTexture(t)
    gl.deleteProgram(program)
  }
  function buffer(data){
    const b=gl.createBuffer()
    buffers.push(b)
    gl.bindBuffer(gl.ARRAY_BUFFER,b)
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW)
    return b
  }
  try{
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(kind)
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      gl.attachShader(program,shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Span shader '+gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.disable(gl.DITHER)
    gl.enable(gl.SCISSOR_TEST)
    buffer(new Float32Array([0,0,1,0,0,1,1,1]))
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)
    gl.vertexAttribDivisor(1,1)
    gl.vertexAttribI4ui(1,0,0,0,0)
    gl.uniform2f(gl.getUniformLocation(program,'size'),w,h)
    gl.uniform1i(gl.getUniformLocation(program,'compact'),+compact)
    for(const {source,fixed,skip,vertices} of layouts){
      const vbo=buffer(compact?source.copyVertices(fixed?fixed.layers:0):source.copyProgram().subarray(skip))
      let plate=null
      if(source.ground||fixed){
        plate=gl.createTexture()
        textures.push(plate)
        gl.bindTexture(gl.TEXTURE_2D,plate)
        gl.texStorage2D(gl.TEXTURE_2D,1,fixed?gl.R8:gl.RGBA8,w,h)
        if(fixed){
          gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RED,gl.UNSIGNED_BYTE,source.copyFoundation())
          gl.pixelStorei(gl.UNPACK_ALIGNMENT,4)
        }
        for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST)
      }
      views.push({source,vbo,plate,skip,vertices,first:fixed?fixed.layers*3:0,
        colors:fixed?new Uint32Array(fixed.layers+1):null})
    }
    if(gl.getError()!==0)throw Error('Resident allocation failed')
  }catch(e){close();throw e}
  const outputSize=gl.getUniformLocation(program,'outputSize')
  gl.uniform2i(outputSize,w,h)
  const ink=gl.getUniformLocation(program,'ink'),base=gl.getUniformLocation(program,'base')
  const top=gl.getUniformLocation(program,'top')
  const indexed=gl.getUniformLocation(program,'indexed'),palette=gl.getUniformLocation(program,'palette[0]')
  return {
    bytes,close,
    resize(targetWidth,targetHeight){
      if(!Number.isSafeInteger(targetWidth)||!Number.isSafeInteger(targetHeight)||
        targetWidth<cols||targetHeight<rows||targetWidth>width||targetHeight>height||
        targetWidth%cols||targetHeight%rows)throw RangeError('Invalid resident output grid')
      if(closed||gl.isContextLost())throw Error('Recreate the resident destination')
      if(canvas.width===targetWidth&&canvas.height===targetHeight&&dw*cols===targetWidth&&dh*rows===targetHeight)return false
      canvas.width=targetWidth
      canvas.height=targetHeight
      if(gl.drawingBufferWidth!==targetWidth||gl.drawingBufferHeight!==targetHeight)
        throw Error('Resident resize failed')
      dw=targetWidth/cols
      dh=targetHeight/rows
      gl.uniform2i(outputSize,dw,dh)
      for(const view of views)view.background=undefined
      return true
    },
    draw(request){
      if(closed||gl.isContextLost()||canvas.width!==dw*cols||canvas.height!==dh*rows)
        throw Error('Recreate the resident destination')
      // Validate all clocks and palettes before changing the first tile.
      const selected=sources.map(s=>s.select(request))
      let calls=0,spans=0,groundBytes=0,changed=0
      for(const [i,view] of views.entries()){
        const {commands,background}=selected[i]
        const patch=view.source.groundPatch(view.revision)
        if(!patch&&view.background===background&&commands.every((n,k)=>n===view.last[k]))continue
        const x=i%cols*dw,y=Math.floor(i/cols)*dh
        gl.viewport(x,canvas.height-y-dh,dw,dh)
        gl.scissor(x,canvas.height-y-dh,dw,dh)
        if(view.plate){
          gl.bindTexture(gl.TEXTURE_2D,view.plate)
          if(patch){
            gl.texSubImage2D(gl.TEXTURE_2D,0,patch.x,patch.y,patch.width,patch.height,
              gl.RGBA,gl.UNSIGNED_BYTE,patch.data)
            groundBytes+=patch.data.length
            view.revision=patch.revision
          }
          gl.uniform1i(indexed,+!!view.colors)
          if(view.colors){
            view.colors[0]=background
            for(let j=0;j<view.first;j+=3)view.colors[1+j/3]=commands[j+2]
            gl.uniform1uiv(palette,view.colors)
          }
          gl.uniform1i(base,1)
          gl.uniform2i(top,x,canvas.height-y)
          gl.disableVertexAttribArray(1)
          gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
        }else{
          gl.clearColor((background&255)/255,((background>>>8)&255)/255,((background>>>16)&255)/255,1)
          gl.clear(gl.COLOR_BUFFER_BIT)
        }
        changed++
        gl.uniform1i(base,0)
        gl.bindBuffer(gl.ARRAY_BUFFER,view.vbo)
        gl.enableVertexAttribArray(1)
        for(let j=view.first;j<commands.length;j+=3){
          const count=commands[j+1]
          if(!count)continue
          if(compact)gl.vertexAttribIPointer(1,1,gl.UNSIGNED_INT,4,commands[j]*2+view.vertices.offsets[j/3])
          else gl.vertexAttribIPointer(1,2,gl.UNSIGNED_INT,8,commands[j]*4-view.skip)
          gl.uniform1ui(ink,commands[j+2])
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count)
          spans+=count
          calls++
        }
        view.background=background
        view.last=commands
      }
      return {changed,calls,spans,groundBytes}
    }
  }
}
