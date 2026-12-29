// Alternate full and sparse updates of the same pixels. Read back once
// per batch to account for queued work without timing each readback.
import {chromium} from 'playwright'
import {textureViewport} from '../../blood-native/viewport/texture.mjs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const compare=process.argv.includes("--joins")
const w=960,h=540,n=24
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']})
try{
  const page=await browser.newPage({offline:true})
  await page.addScriptTag({content:'window.createTexture='+textureViewport.toString()})
  for(const moving of [false,true]){
    const input=Buffer.alloc(n*16)
    for(let i=0;i<n;i++){
      input.writeBigUInt64LE(moving?BigInt(i):71n,i*16)
      input.writeUInt32LE(180+i,i*16+8)
      input.writeUInt32LE(i,i*16+12)
    }
    const stream=mode=>execFileSync(resolve(process.argv[2]),['demo',w,h,n,mode].map(String),{
      env:{...process.env,PP_PACK_DIR:resolve('blood-native/packs')},
      input,maxBuffer:64<<20,stdio:['pipe','pipe','pipe']})
    const modes=compare?['delta','join','wide']:['delta']
    const packets=modes.map(mode=>stream(mode).toString('base64'))
    const result=await page.evaluate(({w,h,n,packets,modes})=>{
      const canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const gl=canvas.getContext('webgl2',{premultipliedAlpha:false,antialias:false})
      const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
      function decode(blob){
      const binary=atob(blob),bytes=new Uint8Array(binary.length)
      for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
      const view=new DataView(bytes.buffer),u=at=>view.getUint32(at,true)
      const ring=new Uint8Array(w*h*4),delta=[],full=[]
      let at=0,rectangles=0
      for(let i=0;i<n;i++){
        const start=at,count=u(at+12)
        if(i)rectangles+=count
        at+=16
        for(let j=0;j<count;j++){
          const x=u(at),y=u(at+4),cw=u(at+8),ch=u(at+12)
          at+=16
          for(let row=0;row<ch;row++){
            ring.set(bytes.subarray(at,at+4*cw),4*((row+y)*w+x))
            at+=4*cw
          }
        }
        delta.push(bytes.subarray(start,at))
        if(modes.length>1)continue
        const packed=new Uint8Array(ring.length+32)
        new Uint32Array(packed.buffer).set([i,u(start+4),u(start+8),1,0,0,w,h])
        packed.set(ring,32)
        full.push(packed)
      }
      if(at!==bytes.length)throw Error('Trailing packet data')
      return {delta,full,rectangles,bytes:bytes.length-delta[0].length}
      }
      const [{delta,full,rectangles,bytes},...other]=packets.map(decode)
      const rgba=new Uint8Array(w*h*4)
      let reference
      function measure(frames){
        const p=createTexture(gl,w,h)
        p.frame(frames[0])
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        const start=performance.now()
        for(let i=1;i<n;i++)p.frame(frames[i])
        const submit=performance.now()
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        const drained=performance.now()
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        if(!reference)reference=rgba.slice()
        else if(rgba.some((v,i)=>v!==reference[i]))throw Error('Different final crop')
        p.close()
        return [submit-start,drained-start].map(t=>Math.round(t*1000/(n-1)))
      }
      const trials=[]
      if(other.length){
        const frames=[delta,...other.map(s=>s.delta)]
        for(const set of frames)measure(set)
        for(let trial=0;trial<12;trial++){
          const result={}
          for(let index=0;index<3;index++){
            const i=(trial+(trial%2?2:1)*index)%3
            result[modes[i]]=measure(frames[i])
          }
          trials.push(result)
        }
        return {renderer,trials,costs:[{rectangles,bytes},...other.map(({rectangles,bytes})=>({rectangles,bytes}))]}
      }
      measure(full);measure(delta)
      for(let trial=0;trial<8;trial++){
        const result={}
        for(const name of trial%2?['full','delta']:['delta','full'])
          result[name]=measure(name==='full'?full:delta)
        trials.push(result)
      }
      return {renderer,trials,rectangles,bytes,fullBytes:(n-1)*full[0].length}
    },{w,h,n,packets,modes})
    assert.doesNotMatch(result.renderer,/swiftshader|unknown|llvmpipe|software/i)
    console.log(JSON.stringify({moving,w,h,n,...result}))
  }
}finally{await browser.close()}
