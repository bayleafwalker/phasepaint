const {chromium}=require('playwright')

;(async()=>{
  const software=process.argv.includes('--software')
  const displace=process.argv.includes('--displace')
  const resizeOffset=process.argv.includes('--resize-offset')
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
    const result=await page.evaluate(({displace,resizeOffset,software})=>{
      const {gl,render}=probe
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
      if(software&&!/SwiftShader|llvmpipe/i.test(renderer))throw Error(`expected software renderer, got ${renderer}`)
      if(!software&&!/NVIDIA|AMD|Intel/i.test(renderer))throw Error(`expected hardware renderer, got ${renderer}`)
      const canvas=gl.canvas
      if(canvas.width!==3440||canvas.height!==1440)throw Error(`unexpected initial drawing buffer ${canvas.width}x${canvas.height}`)
      const width=32,height=32,left=120,bottom=120
      const bytes=new Uint8Array(width*height*4)
      function windowAt(t,x,y){
        render(t,x,y,1)
        gl.readPixels(left,bottom,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU readback failed')
        return bytes.slice()
      }
      const tickA=2400,tickB=3864,x=12460,y=16600
      const first=windowAt(tickA,x,y)
      windowAt(tickB,x,y)
      const replay=windowAt(tickA,x,y+(displace?1:0))
      if(first.some((value,i)=>value!==replay[i]))throw Error('seek to the same target depends on intervening seek')
      const firstB=windowAt(tickB,x,y)
      windowAt(tickA,x,y)
      const replayB=windowAt(tickB,x,y)
      if(firstB.some((value,i)=>value!==replayB[i]))throw Error('seek to the second target depends on seek history')

      const baseline=windowAt(tickB,x,y)
      canvas.width=1720
      canvas.height=720
      gl.viewport(0,0,canvas.width,canvas.height)
      if(canvas.width!==1720||canvas.height!==720)throw Error(`resize did not update drawing buffer: ${canvas.width}x${canvas.height}`)
      const resized=windowAt(tickB,x+(resizeOffset?100:0),y)
      if(baseline.some((value,i)=>value!==resized[i]))throw Error('fixed world window changed after drawing-buffer resize')
      if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('WebGL context unhealthy after resize')
      return {renderer,seekOrderIndependent:true,resizeFrom:'3440 × 1440',resizeTo:'1720 × 720',window:`${width} × ${height}`,resizePixelsCompared:width*height,repeatableAfterResize:true}
    },{displace,resizeOffset,software})
    console.log(JSON.stringify(result,null,2))
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
