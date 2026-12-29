const {chromium}=require('playwright')

;(async()=>{
  const software=process.argv.includes('--software')
  const loseContext=process.argv.includes('--lose-context')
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
    const result=await page.evaluate(({loseContext,software})=>{
      const {gl,render}=probe
      const rendererExt=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=gl.getParameter(rendererExt?rendererExt.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
      if(software&&!/SwiftShader|llvmpipe/i.test(renderer))throw Error(`expected software renderer, got ${renderer}`)
      if(!software&&!/NVIDIA|AMD|Intel/i.test(renderer))throw Error(`expected hardware renderer, got ${renderer}`)
      const canvas=gl.canvas
      const width=canvas.width,height=canvas.height
      if(width!==3440||height!==1440)throw Error(`unexpected drawing buffer ${width}x${height}`)
      const framebufferBytes=width*height*4
      if(framebufferBytes>20*1024*1024)throw Error(`drawing buffer exceeds 20 MiB: ${framebufferBytes}`)
      const windowWidth=48,windowHeight=48
      const bytes=new Uint8Array(windowWidth*windowHeight*4)
      const signatures=new Set()
      let draws=0,readbackBytes=0
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0,height-192,192,192)
      function visit(t,x,y){
        gl.enable(gl.BLEND)
        for(let sample=0;sample<8;sample++){
          gl.blendColor(0,0,0,1/(sample+1))
          gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA)
          render((t+sample)%5760,x,y,1)
          draws++
        }
        gl.disable(gl.BLEND)
        gl.readPixels(0,height-windowHeight,windowWidth,windowHeight,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        readbackBytes+=bytes.byteLength
        if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU readback failed during motion')
        let hash=2166136261
        for(const value of bytes)hash=Math.imul(hash^value,16777619)
        signatures.add(hash>>>0)
        return bytes.slice()
      }
      const start=performance.now()
      let first
      for(let frame=0;frame<96;frame++){
        const tick=(frame*59)%5760
        const x=Math.round(frame*673)% (68800-3440)
        const y=Math.round((frame*997)% (28800-1440))
        const pixels=visit(tick,x,y)
        if(frame===0)first=pixels
      }
      if(loseContext)gl.getExtension('WEBGL_lose_context')?.loseContext()
      const replay=visit(0,0,0)
      if(first.some((pixel,i)=>pixel!==replay[i]))throw Error('repeat seek differs after rapid motion')
      if(signatures.size<24)throw Error(`motion sampled too little visible detail (${signatures.size} unique windows)`)
      if(readbackBytes>1024*1024)throw Error(`bounded readbacks exceeded 1 MiB: ${readbackBytes}`)
      if(gl.isContextLost())throw Error('WebGL context lost during motion')
      return {renderer,frames:96,draws,scissor:'192 × 192',uniqueWindows:signatures.size,repeatSeek:true,canvas:`${width} × ${height}`,framebufferMiB:+(framebufferBytes/1048576).toFixed(2),readbackKiB:+(readbackBytes/1024).toFixed(1),elapsedMs:+(performance.now()-start).toFixed(1)}
    },{loseContext,software})
    console.log(JSON.stringify(result,null,2))
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
