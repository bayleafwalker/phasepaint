// Headless Canvas CPU submission comparison on real source-sized plates.
// Read back outside the timer to force completion and check composition.
import {chromium} from 'playwright'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {edition,crc} from './edition.mjs'
import assert from 'node:assert/strict'
const dir=process.argv[2]
const read=file=>readFileSync(join(dir,file))
const print=edition(read('edition.pt'))
const files=new Map()
for(const file of ['life.wasm','program.mjs'])files.set(file,readFileSync('experiments/living/lifeblood/'+file))
files.set('present.mjs',readFileSync('sdk/tiles/present.mjs'))
if(print.ground){
  const g=read('ground.rgba')
  assert.equal(crc(g),print.rgba)
  files.set('ground',g)
}
for(const [i,tile] of print.tiles.entries()){
  const data=read(i+'.lfb')
  assert.equal(crc(data),tile.raw)
  files.set(i+'.lfb',data)
}
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  await page.route('**/*',route=>{
    const f=new URL(route.request().url()).pathname.slice(1)
    if(!f)return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    if(!files.has(f))return route.abort()
    return route.fulfill({contentType:f.endsWith('.mjs')?'text/javascript':'application/octet-stream',body:files.get(f)})
  })
  await page.goto('https://print.test/')
  console.log(await page.evaluate(async hasGround=>{
    const {openProgram}=await import('./program.mjs')
    const {plan,strips}=await import('./present.mjs')
    const read=async f=>new Uint8Array(await (await fetch(f)).arrayBuffer())
    const wasm=await read('life.wasm'),base=hasGround?await read('ground'):null
    const modes=['whole','box','bands','auto','strips']
    const stats=modes.map(()=>({ms:0,calls:0,area:0}))
    const contexts=modes.map(()=>new OffscreenCanvas(1280,720).getContext('2d',{alpha:false,willReadFrequently:true}))
    for(let i=0;i<9;i++){
      const ground=base?new Uint8Array(1280*720*4):undefined
      if(base)for(let y=0;y<720;y++){
        const start=((Math.floor(i/3)*720+y)*3840+i%3*1280)*4
        ground.set(base.subarray(start,start+5120),y*5120)
      }
      const p=await openProgram(wasm,await read(i+'.lfb'),ground,{patches:true})
      for(let j=-1;j<48;j++){
        const patch=p.patch(j<0?3599:j)
        const image=new ImageData(patch.rgba,1280,720)
        for(let k=0;k<modes.length;k++){
          const m=(j+5+k)%modes.length,ctx=contexts[m]
          const t=performance.now()
          const boxes=m===4?strips(patch,1280,720):m?plan(patch,1280,720,[0,1000000,0,32768][m]):[[0,0,1280,720]]
          for(const box of boxes)ctx.putImageData(image,0,0,...box)
          if(j>=0){
            stats[m].ms+=performance.now()-t
            stats[m].calls+=boxes.length
            for(const b of boxes)stats[m].area+=b[2]*b[3]
          }
          if(j<3||j%8===7){
            const rgba=ctx.getImageData(0,0,1280,720).data
            const a=new Uint32Array(rgba.buffer),b=new Uint32Array(patch.rgba.buffer)
            for(let x=0;x<a.length;x++)if(a[x]!==b[x])throw Error([m,i,j,x].join('/'))
          }
        }
      }
    }
    return stats.map(({ms,calls,area},i)=>[modes[i],ms/48,calls/48,100*area/(48*3840*2160)])
  },print.ground))
}finally{await browser.close()}
