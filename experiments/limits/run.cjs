// Fixed, offscreen experiments. No external pages or user-supplied shader code.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
async function run(gpu,inject){
 const browser=await chromium.launch({executablePath:process.env.CHROME,args:gpu?
   ['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']:['--disable-gpu']})
 try{
  const page=await browser.newPage()
  await page.route('https://phasepaint.test/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await page.goto('https://phasepaint.test/')
  const result=await page.evaluate(async({gpu,inject,wasm,stall})=>{
    const side=1024,n=side*side,words=4096
    // One tile in a 2^32 × 2^32 coordinate space. No full-image multiplication.
    let draw,read,renderer,gl
    if(!gpu){
      const api=(await WebAssembly.instantiate(Uint8Array.from(atob(wasm),c=>c.charCodeAt(0)))).instance.exports
      api.__wasm_call_ctors?.()
      const base=api.memory.grow(Math.ceil((12*n+words*4)/65536))*65536
      const pixels=new Uint32Array(api.memory.buffer,base,n)
      const offsets=new Uint32Array(api.memory.buffer,base+4*n,n)
      const keys=new Uint32Array(api.memory.buffer,base+8*n,n)
      const ramp=new Uint32Array(api.memory.buffer,base+12*n,words)
      for(let i=0;i<n;i++)offsets[i]=i
      for(let k=0;k<words;k++)ramp[k]=0xff000000|((k*65537)&0xffffff)
      renderer='Blood Wasm, GPU disabled'
      draw=(x,y,t,w)=>{
        for(let j=0,i=0;j<w;j++)for(let a=0;a<w;a++){
          let h=Math.imul(x+a,1597334677)^Math.imul(y+j,3812015801)^Math.imul(t,2246822519)
          h=Math.imul(h^(h>>>16),3266489917)
          keys[i++]=(h^(h>>>13))&4095
        }
        api.cycle(base,w*w,offsets.byteOffset,w*w,keys.byteOffset,w*w,ramp.byteOffset,words,t&15)
      }
      read=w=>new Uint8Array(pixels.buffer,base,w*w*4)
    }else{
      gl=new OffscreenCanvas(side,side).getContext('webgl2',{antialias:false,depth:false})
      if(!gl)throw Error('WebGL2 unavailable')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      renderer=ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      if(!/NVIDIA|AMD|Intel|Apple|Adreno/.test(renderer)||/SwiftShader|llvmpipe/i.test(renderer))throw Error('Need hardware GPU, saw '+renderer)
      const p=gl.createProgram()
      function attach(type,source){
        const s=gl.createShader(type)
        gl.shaderSource(s,'#version 300 es\n'+source)
        gl.compileShader(s)
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
        gl.attachShader(p,s)
      }
      attach(gl.VERTEX_SHADER,'void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(2.*v-1.,0.,1.);}')
      attach(gl.FRAGMENT_SHADER,`precision highp float;
        precision highp int;
        uniform uvec3 pos;
        out vec4 pixel;
        void main(){
          uvec2 at=pos.xy+uvec2(gl_FragCoord.xy);
          uint h=at.x*1597334677u^at.y*3812015801u^pos.z*2246822519u;
          h=(h^(h>>16))*3266489917u;
          uint k=(h^(h>>13))&4095u;
          k=(k&4080u)|((k+pos.z)&15u);
          uint rgb=k*65537u;
          pixel=vec4(uvec4(rgb&255u,(rgb>>8)&255u,(rgb>>16)&255u,255u))/255.;
        }`)
      gl.linkProgram(p)
      if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
      gl.useProgram(p)
      gl.disable(gl.DITHER)
      const loc=gl.getUniformLocation(p,'pos'),fence=new Uint8Array(4)
      draw=(x,y,t,w)=>{
        gl.viewport(0,0,w,w)
        gl.uniform3ui(loc,x,y,t)
        gl.drawArrays(gl.TRIANGLES,0,3)
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,fence)
      }
      read=w=>{
        const a=new Uint8Array(w*w*4)
        gl.readPixels(0,0,w,w,gl.RGBA,gl.UNSIGNED_BYTE,a)
        if(gl.isContextLost()||gl.getError())throw Error('GPU readback failed')
        return a
      }
    }
    const checks=[]
    for(const [x,y,t] of [[0,0,0],[4294966272,4294966272,4294967295],[32768,1234567,83]]){
      draw(x,y,t,side)
      const data=read(side)
      if(inject)data[1025]^=1
      checks.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))))
    }
    const samples=[]
    for(const [w,count] of [[16,4096],[256,512],[1024,256]]){
      for(let i=0;i<8;i++)draw(0,0,i,w)
      const start=performance.now()
      for(let i=0;i<count;i++)if(!stall)draw((i%16)*w,(i>>4)*w,i,w)
      const ms=performance.now()-start
      // Verify the last timed result independently of both render implementations.
      const bytes=read(w),t=count-1
      for(const [a,b] of [[0,0],[w-1,w-1],[w/2,1]]){
        const x=BigInt((t%16)*w+a),y=BigInt(Math.floor(t/16)*w+b)
        let h=(x*1597334677n^y*3812015801n^BigInt(t)*2246822519n)&0xffffffffn
        h=((h^(h>>16n))*3266489917n)&0xffffffffn
        const k=Number((h^(h>>13n))%4096n)
        const rgb=(k-k%16+(k+t)%16)*65537
        const offset=4*(b*w+a)
        for(let i=0;i<3;i++)if(bytes[offset+i]!==((rgb>>>(8*i))&255))
          throw Error('timed draw mismatch at '+[w,a,b])
      }
      if(!(ms>0))throw Error('invalid elapsed time')
      samples.push({w,count,ms,drawsPerSecond:Math.round(1000*count/ms)})
    }
    return {renderer,checks,samples}
  },{gpu,inject,stall:process.argv.includes("--stall"),wasm:gpu?'':fs.readFileSync('blood.wasm').toString('base64')})
  console.log(result.renderer,result.samples)
  assert.equal(new Set(result.checks.map(String)).size,3)
  return result.checks
 }finally{await browser.close()}
}
;(async()=>{
 const cpu=await run(false,false)
 if(process.argv.includes('--cpu'))return
 const gpu=await run(true,process.argv.includes('--inject'))
 assert.deepEqual(cpu,gpu,'CPU/GPU pixel mismatch')
 console.log('Three full tiles matched')
})()
