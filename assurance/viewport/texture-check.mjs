import {chromium} from 'playwright'
import {textureViewport} from '../../blood-native/viewport/texture.mjs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const binary=resolve(process.argv[2])
const hardware=process.argv.includes('--hardware')
const browser=await chromium.launch({executablePath:process.env.CHROME,args:hardware?['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({offline:true})
  await page.addScriptTag({content:'window.createTexture='+textureViewport.toString()})
  for(const mode of process.argv.includes('--joins')?['join','wide']:['delta','short']){
    const w=127,h=69
    const plan=Array.from({length:64},(_,i)=>[i<4?0:i%17,i===0?0:Math.min(i,2)*2+i%13,Math.floor(i/2)%10])
    plan[1]=plan[0]
    plan[12]=[128,1400,600]
    plan[32]=[2**50+9,1,1]
    const input=Buffer.alloc(plan.length*16)
    plan.forEach(([tick,x,y],i)=>{
      input.writeBigUInt64LE(BigInt(tick),16*i)
      input.writeUInt32LE(x,16*i+8)
      input.writeUInt32LE(y,16*i+12)
    })
    const run=op=>execFileSync(binary,['demo',w,h,plan.length,op].map(String),{input,
      stdio:['pipe','pipe','pipe'],maxBuffer:16<<20,env:{...process.env,PP_PACK_DIR:resolve('blood-native/packs')}})
    const full=run('check'),delta=run(mode)
    const result=await page.evaluate(({w,h,ref,stream})=>{
      const canvas=document.createElement('canvas')
      canvas.width=w;canvas.height=h
      const gl=canvas.getContext('webgl2',{premultipliedAlpha:false,antialias:false})
      if(!gl)throw Error('WebGL2 unavailable')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      const backend=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
      const rgba=new Uint8Array(w*h*4)
      const bytes=str=>Uint8Array.from(atob(str),ch=>ch.charCodeAt(0))
      const expected=bytes(ref),data=bytes(stream),view=new DataView(data.buffer)
      const u=i=>view.getUint32(i,true)
      const packets=[]
      let at=0,max=0
      const player=createTexture(gl,w,h)
      while(at<data.length){
        const begin=at,count=u(at+12)
        at+=16
        for(let i=0;i<count;i++)at+=16+4*u(at+8)*u(at+12)
        const packet=data.slice(begin,at)
        max=Math.max(max,player.frame(packet))
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        for(let j=0;j<h;j++)for(let k=0;k<w*4;k++){
          const got=rgba[((h-1-j)*w)*4+k], want=expected[(packets.length*h+j)*w*4+k]
          if(got!==want)throw Error('frame '+packets.length+' row '+j+' byte '+k+' got '+got+' expected '+want)
        }
        packets.push(packet)
      }
      player.close()
      let failures=0
      for(const invalid of [packets[0].slice(0,-1),packets[0].slice(0,8),packets[1],
        new Uint8Array([...packets[0],0]),packets[0].map((x,i)=>i===16?255:x)]){
        const p=createTexture(gl,w,h)
        try{p.frame(invalid)}catch{failures++}
        p.close()
      }
      return {backend,frames:packets.length,hold:packets[1].length,max,failures}
    },{w,h,ref:full.toString('base64'),stream:delta.toString('base64')})
    if(hardware)assert.doesNotMatch(result.backend,/swiftshader|unknown|llvmpipe|software/i)
    assert.equal(result.frames,plan.length)
    assert.equal(result.hold,16)
    assert.equal(result.failures,5)
    assert.ok(mode==='short'?result.max===1:result.max>1)
    console.log({mode,...result,full:full.length,delta:delta.length})
  }
}finally{await browser.close()}
