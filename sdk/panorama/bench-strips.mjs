// Alternate two trusted local readers on the same canvas workload.
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import {painting} from './painting.mjs'

const baseline=readFileSync(process.argv[2])
const module=readFileSync(new URL('./index.mjs',import.meta.url))
const separated=Buffer.from('PN01'+JSON.stringify(['Separated',3440,1440,24,
  [['move',80]],[[0x123456,0xefe768,0,1440,255,-1,0],[0xdff088,0xf0911c,0,1440,198,-1,0]],
  [[-1,0,[0,0],[[0,0,0,0,3440,1440]]],
   [0,0,[0,0,200,0],[[1,0,20,20,120,1100],[1,1,3000,70,3150,1400]]]],
  null,[[-1,0,[0,0],[[1,0,0,0,3440,1440]]]]]))
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<body></body>'})
    if(path==='/current'||path==='/previous')return route.fulfill({contentType:'text/javascript',
      body:path==='/current'?module:baseline})
    if(path==='/scene'||path==='/test')return route.fulfill({body:path==='/scene'?Buffer.from(painting()):separated})
    return route.abort()
  })
  await page.goto('https://reader.test/')
  for(const mode of ['separated','boat','tide','all']){
    const report=await page.evaluate(async({mode,bad})=>{
      const w=3440,h=1440
      const data=new Uint8Array(await (await fetch(mode==='separated'?'/test':'/scene')).arrayBuffer())
      const readers=[]
      for(const path of ['/previous','/current']){
        const scene=(await import(path)).openPanorama(data)
        const canvas=document.createElement('canvas')
        canvas.width=w;canvas.height=h
        const ctx=canvas.getContext('2d',{alpha:false})
        const put=ctx.putImageData.bind(ctx)
        const stats={ms:[],submitMs:[],uploads:[],area:[],drawn:[]}
        const view=await scene.createRenderer({canvas})
        let uploads,area,submit
        ctx.putImageData=(...args)=>{
          const start=performance.now()
          put(...args)
          submit+=performance.now()-start
          area+=args.length===3?w*h:args[5]*args[6]
          uploads++
        }
        const phases=['boat','tide'].includes(mode)?
          Object.fromEntries(scene.info.clocks.filter(c=>c!==mode).map(c=>[c,[0,1]])):{}
        readers.push({stats,view,scene,draw(sample){
          uploads=area=submit=0
          const t=performance.now()
          const {pixelsDrawn,rowsDrawn}=view.updatePanorama({sample,phases})
          const ms=performance.now()-t
          if(sample>=5){
            stats.ms.push(ms);stats.submitMs.push(submit);stats.uploads.push(uploads)
            stats.area.push(area);stats.drawn.push(pixelsDrawn??w*rowsDrawn)
          }
          return new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer)
        }})
      }
      for(let sample=0;sample<45;sample++){
        const a=readers[sample%2].draw(sample),b=readers[1-sample%2].draw(sample)
        if(bad&&sample===1)b[w>>1]^=1
        for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error('Canvas mismatch '+sample+' at '+i)
      }
      return readers.map(({view,scene,stats})=>{
        view.close();scene.close()
        for(const [key,values] of Object.entries(stats)){
          values.sort((a,b)=>a-b)
          stats[key]=+((values[19]+values[20])/2).toFixed(3)
        }
        return stats
      })
    },{mode,bad:!!process.env.PP_BAD_STRIP})
    console.log(JSON.stringify({version:browser.version(),mode,previous:report[0],current:report[1]}))
  }
}finally{await browser.close()}
