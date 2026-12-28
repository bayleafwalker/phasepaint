import {chromium} from 'playwright'
import sharp from 'sharp'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {compile} from './export.mjs'

const fixtures=[
  ['north-mole',96,48,1,[0,12,71,72,144,719,720,2880]],
  ['reed-light',64,32,1,[0,12,95,96,301,1164,1956,1957]],
  ['orchard',1720,720,2,[0,1,71,191,383,384]]
]

const browser=await chromium.launch({executablePath:process.env.CHROME})
const dir=await mkdtemp(join(tmpdir(),'life-svg-'))
try{
  const cdp=await browser.newBrowserCDPSession()
  async function cpu(){
    const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
    return new Map(processInfo.map(p=>[p.id,p.cpuTime]))
  }
  async function measure(page,src){
    await page.evaluate(async url=>{
      const img=document.querySelector('img')
      img.src=url
      await img.decode()
    },src)
    await page.waitForTimeout(500)
    const start=await cpu(),then=performance.now()
    await page.waitForTimeout(3000)
    const stop=await cpu(),elapsed=performance.now()-then
    let seconds=0
    for(const [id,before] of start)if(stop.has(id))seconds+=stop.get(id)-before
    return +(seconds*100000/elapsed).toFixed(2)
  }
  for(const [name,width,height,cell,ticks] of fixtures){
    const file=(cell===2?'../../directions/':'../../living/lifeblood/packs/')+name+'.qfp.gz'
    const bytes=await readFile(new URL(file,import.meta.url))
    await writeFile(join(dir,'demo.qfp.gz'),bytes)
    const {svg,hz,paths,animations}=compile(bytes,{width,height,cell})
    if(cell===1)assert.equal(svg,await readFile(new URL(name+'.svg',import.meta.url),'utf8'))
    assert.doesNotMatch(svg,/<script|href=|\bon\w+=|url\(/i)
    const page=await browser.newPage({viewport:{width,height}})
    await page.setContent('<style>body{margin:0}svg,img{display:block}</style>'+svg)
    for(const tick of ticks){
      const native=execFileSync(process.env.PLAYER,['--seek','demo',String(tick)],{
        env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000})
      await page.evaluate(time=>{
        const el=document.querySelector('svg')
        el.pauseAnimations()
        el.setCurrentTime(time)
      },(tick+.5)/hz)
      const png=await page.screenshot()
      const svgFrame=await sharp(png).ensureAlpha().raw().toBuffer()
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const a=svgFrame.readUInt32LE((y*width+x)*4)
        const b=native.readUInt32LE((y*1720+x)*4)
        if(a!==b)assert.fail(name+' tick '+tick+' at '+x+','+y+' got '+a.toString(16)+' expected '+b.toString(16))
      }
    }
    const stats={name,hz,paths,animations,bytes:svg.length,gzip:gzipSync(svg,{level:9}).length,ticks}
    console.log(JSON.stringify(stats))
    if(!process.argv.includes('--no-cpu')){
      const staticSvg=svg.replace(/<animate [^>]+\/>/g,'')
      await page.route('https://svg.test/**',r=>r.fulfill({contentType:'image/svg+xml',
        body:r.request().url().endsWith('still.svg')?staticSvg:svg}))
      await page.setContent('<style>body{margin:0}img{display:block}</style><img>')
      const still=await measure(page,'https://svg.test/still.svg')
      const a=await page.screenshot()
      const moving=await measure(page,'https://svg.test/moving.svg')
      const b=await page.screenshot()
      await page.waitForTimeout(350)
      const c=await page.screenshot()
      assert(!a.equals(b)||!a.equals(c))
      assert(!b.equals(c),'Image embedding must animate')
      const stillSamples=[still],motionSamples=[moving]
      // Reverse the order in the middle trial. New URLs restart the SVG.
      for(const attempt of [2,3]){
        const base='https://svg.test/'+attempt+'/'
        if(attempt===2)motionSamples.push(await measure(page,base+'moving.svg'))
        stillSamples.push(await measure(page,base+'still.svg'))
        if(attempt===3)motionSamples.push(await measure(page,base+'moving.svg'))
      }
      console.log(JSON.stringify({name,browser:browser.version(),stillSamples,motionSamples}))
    }
    await page.close()
  }
}finally{
  await browser.close()
  await rm(dir,{recursive:true,force:true})
}
