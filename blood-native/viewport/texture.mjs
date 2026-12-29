// Feed complete frame packets from the local Blood viewport stream.
// The host owns the WebGL2 context and a drawing buffer of exactly w × h.
export function textureViewport(gl,w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>1720||h>720||
    gl.drawingBufferWidth!==w||gl.drawingBufferHeight!==h)throw Error('Viewport dimensions')
  const program=gl.createProgram()
  function shader(type,source){
    const object=gl.createShader(type)
    gl.shaderSource(object,'#version 300 es\n'+source)
    gl.compileShader(object)
    if(!gl.getShaderParameter(object,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(object))
    gl.attachShader(program,object)
    gl.deleteShader(object)
  }
  shader(gl.VERTEX_SHADER,`
    void main(){
      gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
    }`)
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    precision highp int;
    uniform highp sampler2D ring;
    uniform ivec2 origin;
    out vec4 color;
    void main(){
      ivec2 size=textureSize(ring,0);
      ivec2 p=ivec2(gl_FragCoord.xy);
      p.y=size.y-1-p.y;
      color=texelFetch(ring,(origin+p)%size,0);
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  gl.viewport(0,0,w,h)
  const origin=gl.getUniformLocation(program,'origin')
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h)
  let next=0,valid=true
  function fail(message){valid=false;throw Error(message)}
  function frame(bytes){
    if(!valid||gl.isContextLost())fail('Rebuild viewport and restart stream')
    if(!(bytes instanceof Uint8Array)||bytes.length<16||bytes.length>16+w*h*4+512*16)
      fail('Invalid frame length')
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const word=offset=>data.getUint32(offset,true)
    const x=word(4),y=word(8),count=word(12)
    if(word(0)!==next||x>=w||y>=h||count>512)fail('Invalid frame or sequence gap')
    let offset=16
    const rects=[]
    for(let i=0;i<count;i++){
      if(offset+16>bytes.length)fail('Truncated rectangle')
      const a=word(offset),b=word(offset+4),cw=word(offset+8),ch=word(offset+12)
      if(!cw||!ch||a+cw>w||b+ch>h)fail('Rectangle outside viewport')
      if(rects.some(([u,v,r,s])=>u<a+cw&&a<u+r&&v<b+ch&&b<v+s))fail('Overlapping rectangles')
      offset+=16
      rects.push([a,b,cw,ch,offset])
      offset+=4*cw*ch
    }
    if(offset!==bytes.length)fail('Incomplete or trailing payload')
    if(!next&&(count!==1||rects[0][2]!==w||rects[0][3]!==h))fail('First frame must fill texture')
    for(const [a,b,cw,ch,at] of rects)
      gl.texSubImage2D(gl.TEXTURE_2D,0,a,b,cw,ch,gl.RGBA,gl.UNSIGNED_BYTE,bytes,at)
    gl.uniform2i(origin,x,y)
    gl.drawArrays(gl.TRIANGLES,0,3)
    if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())fail('Texture update failed')
    next++
    return count
  }
  return {frame,close(){valid=false;gl.deleteTexture(texture);gl.deleteProgram(program)}}
}
