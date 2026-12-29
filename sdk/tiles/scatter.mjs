// One retained, opaque WebGL2 destination. Blood resolves composition order.
// One upload and draw per nonempty tile, irrespective of how many cells moved.
const vertex=`#version 300 es
precision highp usampler2D;
uniform usampler2D ink;
uniform ivec2 size;
uniform bool dense;
flat out ivec2 record;
flat out ivec2 origin;
void main(){
  record=ivec2((gl_InstanceID%16)*65,gl_InstanceID/16);
  uint pos=dense?0u:texelFetch(ink,record,0).r;
  origin=ivec2(pos&65535u,pos>>16);
  ivec2 corner=ivec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 p=vec2(origin+corner*(dense?size:ivec2(8)))/vec2(size);
  gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D ink;
uniform bool dense;
uniform ivec2 top;
flat in ivec2 record;
flat in ivec2 origin;
out vec4 color;
void main(){
  ivec2 p=ivec2(int(gl_FragCoord.x)-top.x,top.y-1-int(gl_FragCoord.y))-origin;
  ivec2 src=dense?p:record+ivec2(1+p.x+8*p.y,0);
  uint c=texelFetch(ink,src,0).r;
  color=vec4(uvec4(c,c>>8,c>>16,c>>24)&255u)/255.;
}`

export function scatter(canvas,w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||w>1720||h<1||h>720||
    canvas.width%w||canvas.height%h)throw RangeError('Invalid tile grid')
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true,depth:false})
  if(!gl)throw Error('WebGL2 unavailable')
  const program=gl.createProgram()
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(kind)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const message=gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw Error('Cell shader failed '+message)
  }
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  gl.enable(gl.SCISSOR_TEST)
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.R32UI,Math.max(w,1040),Math.max(h,Math.floor(w*h/4160)))
  for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.NEAREST)
  gl.uniform2i(gl.getUniformLocation(program,'size'),w,h)
  const denseFlag=gl.getUniformLocation(program,'dense'),top=gl.getUniformLocation(program,'top')
  const width=canvas.width,height=canvas.height
  let closed=false
  return {
    upload(x,y,{rgba,dense,count}){
      if(closed||gl.isContextLost()||canvas.width!==width||canvas.height!==height)
        throw Error('Recreate the destination and invalidate tiles')
      if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x%w||y%h||x+w>width||y+h>height||
        typeof dense!=='boolean'||!Number.isInteger(count)||count<0||count>Math.floor(w*h/4160)*16||
        (dense&&count)||!(rgba instanceof Uint8ClampedArray)||rgba.length!==w*h*4)
        throw RangeError('Invalid tile batch')
      if(!dense&&!count)return 0
      const u=dense?w:1040,v=dense?h:Math.ceil(count/16)
      gl.viewport(x,height-y-h,w,h)
      gl.scissor(x,height-y-h,w,h)
      gl.uniform2i(top,x,height-y)
      gl.uniform1i(denseFlag,+dense)
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,u,v,gl.RED_INTEGER,gl.UNSIGNED_INT,
        new Uint32Array(rgba.buffer,rgba.byteOffset,u*v))
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,dense?1:count)
      return u*v*4
    },
    close(){
      gl.deleteTexture(texture)
      gl.deleteProgram(program)
      closed=true
    }
  }
}
