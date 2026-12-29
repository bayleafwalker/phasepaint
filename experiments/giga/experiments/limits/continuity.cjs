const {chromium}=require('playwright')
const assert=require('node:assert/strict')

;(async()=>{
  const software=process.argv.includes('--software')
  const displace=process.argv.includes('--displace')
  const browser=await chromium.launch({
    executablePath:process.env.CHROME,
    headless:true,
    args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=gl','--ozone-platform=wayland',...(software?['--enable-unsafe-swiftshader']:[])]
  })
  try{
    const page=await browser.newPage({viewport:{width:3440,height:1440}})
    page.on('pageerror',error=>{throw error})
    await page.goto((process.env.ORIGIN||'http://127.0.0.1:8080')+'/experiments/giga/?still')
    await page.waitForFunction(()=>window.probe)
    const renderer=await page.evaluate(()=>{
      const ext=probe.gl.getExtension('WEBGL_debug_renderer_info')
      return probe.gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:probe.gl.RENDERER)
    })
    if(software&&!/SwiftShader|llvmpipe/i.test(renderer))throw Error(`expected software renderer, got ${renderer}`)
    if(!software&&!/NVIDIA|AMD|Intel/i.test(renderer))throw Error(`expected hardware renderer, got ${renderer}`)
    const result=await page.evaluate(({displace})=>{
      const {gl,render}=probe
      const width=32,height=32,left=120,bottom=120
      const bytes=new Uint8Array(width*height*4)
      function windowAt(t,x,y){
        render(t,x,y,1)
        gl.readPixels(left,1440-bottom-height,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU readback failed')
        return new Uint32Array(bytes.slice().buffer)
      }
      const originX=357*40+3,originY=417*40+9,step=16,tick=900
      const first=windowAt(tick,originX,originY)
      const replay=windowAt(tick,originX,originY)
      if(first.some((pixel,i)=>pixel!==replay[i]))throw Error('repeat seek differs')
      let comparisons=0,changed=0
      for(let offset=0;offset<step*5;offset+=step){
        const a=windowAt(tick,originX+offset,originY)
        const b=windowAt(tick,originX+offset+step+(displace&&offset===step?1:0),originY)
        for(let row=0;row<height;row++)for(let col=0;col<width-step;col++){
          const av=a[row*width+col+step],bv=b[row*width+col]
          comparisons++
          if(av!==bv)throw Error(`pan discontinuity at step ${offset+step}, row ${row}, column ${col}`)
          if(av!==first[row*width+col+step])changed++
        }
      }
      if(changed<20)throw Error('window did not traverse visible detail')
      return {window:`${width} × ${height}`,overlapComparisons:comparisons,panSteps:5,changedOverlapPixels:changed,repeatSeek:true}
    },{displace})
    console.log(JSON.stringify({renderer,...result},null,2))
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
