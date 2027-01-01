// Browser transport, a thin Wasm host, and optional indexed scanout.
const WIDTH=1720,HEIGHT=720,N=WIDTH*HEIGHT,MAX=35*1024*1024
function requirePack(ok){if(!ok)throw Error('Invalid or unsupported painting')}
// Older browsers, including Chrome 123, cannot iterate a ReadableStream directly.
async function* chunksOf(stream){
  const reader=stream.getReader()
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)return
      yield value
    }
  }finally{await reader.cancel()}
}
async function inflatePack(blob){
  requirePack(blob.size<=MAX)
  const stream=blob.stream().pipeThrough(new DecompressionStream('gzip'))
  const chunks=[]
  let bytes=0
  for await(const part of chunksOf(stream)){
    bytes+=part.length
    requirePack(bytes<=MAX)
    chunks.push(part)
  }
  const raw=new Uint8Array(bytes)
  let pos=0
  for(const part of chunks){raw.set(part,pos);pos+=part.length}
  return raw
}
async function unpack(blob){return unpackBytes(await inflatePack(blob))}
function unpackBytes(raw){
  const bytes=raw.byteLength
  let pos=0
  const view=new DataView(raw.buffer,raw.byteOffset,bytes)
  pos=0
  function word(){requirePack(pos+4<=bytes);pos+=4;return view.getUint32(pos-4,true)}
  const magic=word()
  if(magic===0x31504651){
    requirePack(bytes%4===0&&bytes<=33554432)
    return new Uint32Array(raw.slice().buffer)
  }
  const count=word()
  requirePack(magic===0x32504651&&count>0&&count<=2048)
  const out=new Uint32Array(8388608)
  let used=0
  for(let b=0;b<count;b++){
    const kind=word(),length=word()
    requirePack(kind<=6&&length>0&&length<=out.length-used)
    const start=used
    if(kind===6){
      const source=word(),offset=word(),size=length-384
      requirePack(size>0&&offset<384&&source+length<=start)
      out.set(out.subarray(source,source+size),used)
      used+=size
      for(let j=0;j<384;j++)out[used++]=out[source+size+(j+offset)%384]
    }else if(kind===1||kind===2){
      const offset=pos
      if(kind===1)pos+=1024
      requirePack(pos+kind*length<=bytes)
      for(let j=0;j<length;j++){
        out[used++]=kind===1?view.getUint32(offset+4*raw[pos],true):view.getUint16(pos,true)
        pos+=kind
      }
    }else if(kind===3||kind===4){
      const rows=length/kind
      requirePack(Number.isInteger(rows)&&rows<=2048)
      for(let c=0;c<kind;c++)for(let r=0;r<rows;r++){
        const i=start+r*kind+c
        out[i]=word()+(kind===3&&!c&&r?out[i-3]:0)
      }
      used+=length
    }else for(let j=0;j<length;j++){
      const v=word()
      if(kind===5&&j){
        requirePack(v&&v+out[used-1]<=0xffffffff)
        out[used]=v+out[used-1]
      }else out[used]=v
      used++
    }
  }
  requirePack(pos===bytes)
  return out.subarray(0,used)
}

async function painting(blob,canvas,gpu,wasm='runtime.wasm'){
  const [data,module]=await Promise.all([unpack(blob),fetch(wasm).then(r=>r.arrayBuffer())])
  return indexedDevice(data,canvas,gpu,module)
}
async function indexedDevice(data,canvas,gpu,module){
  const e=(await WebAssembly.instantiate(module)).instance.exports
  e.__wasm_call_ctors()
  function alloc(n,size=4){
    const p=e.blood_alloc(n*size,16)
    requirePack(p>0)
    return [p,n]
  }
  const words=([p,n])=>new Uint32Array(e.memory.buffer,p,n)
  const pack=alloc(data.length),table=alloc(e.layout(),8),base=alloc(N)
  words(pack).set(data)
  const mode=e.prepare(...pack,...table,...base)
  requirePack(mode===1||mode===2)
  if(gpu&&mode===2){
    const keys=alloc(N),paths=alloc(N),groups=e.atlas(...pack,...table,...keys,...paths)
    if(groups>=0){
      const lookup=alloc((4096*data[4]+groups+1024)&~1023)
      const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
      if(gl){
        const pass=scanout(gl,words(base),words(keys),words(paths),words(lookup),4096*data[4])
        return {name:'GPU · WebGL2',gl,draw(t,view){
          e.inks(...pack,...table,...lookup,BigInt(t))
          pass(view)
        }}
      }
    }
  }
  const pixels=alloc(N),ctx=canvas.getContext('2d',{alpha:false})
  const image=new ImageData(new Uint8ClampedArray(e.memory.buffer,pixels[0],N*4),WIDTH)
  let last=-2n
  return {name:'CPU · WebAssembly',ctx,draw(t,composeOnly=false){
    t=BigInt(t)
    e.frame(...base,...pixels,...pack,...table,t,last+1n===t?1:0)
    if(!composeOnly)ctx.putImageData(image,0,0)
    last=t
  }}
}
function viewportPass(gl,source){
  const program=gl.createProgram()
  function shader(type,src){
    const s=gl.createShader(type)
    gl.shaderSource(s,'#version 300 es\n'+src)
    gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
      const message=gl.getShaderInfoLog(s)
      gl.deleteShader(s)
      throw Error(message)
    }
    gl.attachShader(program,s)
    gl.deleteShader(s)
  }
  try{
    shader(gl.VERTEX_SHADER,'void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.0*v-1.0,0.,1.);}')
    shader(gl.FRAGMENT_SHADER,source)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  }catch(error){
    gl.deleteProgram(program)
    throw error
  }
  gl.useProgram(program)
  gl.disable(gl.DITHER)

  const location=name=>gl.getUniformLocation(program,name)
  const origin=location('originPixel'),extent=location('extent'),size=location('resolution'),margin=location('margin')
  function view(x,y,width,height,w,h,pad=0){
    gl.viewport(0,0,w+2*pad,h+2*pad)
    gl.uniform1i(margin,pad)
    gl.uniform2i(size,w,h)
    gl.uniform2i(origin,x,y)
    gl.uniform2i(extent,width,height)
  }
  return {location,view,submit(){gl.drawArrays(gl.TRIANGLES,0,3)}}
}

function scanout(gl,base,keys,paths,lookup,offset){
  const pass=viewportPass(gl,`precision highp float;
    precision highp int;
    uniform ivec2 originPixel,extent,resolution;
    uniform highp usampler2D base,keys,paths,lookup;
    out vec4 pixel;
    uint getWord(uint i){return texelFetch(lookup,ivec2(i%1024u,i/1024u),0).r;}
    void main(){
      ivec2 at=ivec2(gl_FragCoord.xy);
      at.y=resolution.y-1-at.y;
      at=originPixel+((2*at+1)*extent)/(2*resolution);
      uint group=texelFetch(paths,at,0).r;
      if(group!=0u){
        int i=at.y*1720+at.x+int(getWord(${offset}u+group));
        at=ivec2(i%1720,i/1720);
      }
      uint k=texelFetch(keys,at,0).r;
      uint v=k==0xffffffffu?texelFetch(base,at,0).r:getWord(k&0x7fffffffu);
      uvec3 rgb=uvec3(v,v>>8,v>>16)&255u;
      if(k!=0xffffffffu && (k>>31)!=0u){
        uint b=texelFetch(base,at,0).r,a=v>>24;
        rgb=(rgb*a+(uvec3(b,b>>8,b>>16)&255u)*(255u-a)+127u)/255u;
      }
      pixel=vec4(vec3(rgb)/255.,1.);
    }`)
  let unit=0
  for(const [name,plane] of Object.entries({base,keys,paths,lookup})){
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    const width=plane===lookup?1024:WIDTH
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R32UI,width,plane.length/width,0,gl.RED_INTEGER,gl.UNSIGNED_INT,plane)
    gl.uniform1i(pass.location(name),unit++)
  }
  requirePack(!gl.getError())
  return (view)=>{
    const {x=0,y=0,width=WIDTH,height=HEIGHT}=view??{}
    requirePack(Number.isInteger(x)&&Number.isInteger(y)&&Number.isInteger(width)&&Number.isInteger(height)&&
      x>=0&&y>=0&&width>0&&height>0&&x+width<=WIDTH&&y+height<=HEIGHT)
    pass.view(x,y,width,height,gl.drawingBufferWidth,gl.drawingBufferHeight)
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1024,lookup.length/1024,gl.RED_INTEGER,gl.UNSIGNED_INT,lookup)
    pass.submit()
  }
}
