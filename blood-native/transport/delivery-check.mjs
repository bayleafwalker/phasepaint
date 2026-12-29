import {chromium} from 'playwright'
import {createInterface} from 'node:readline'

const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  await page.goto(process.argv[2])
  await page.evaluate(async()=>{
    window.loadEdition=(await import('/blood-native/transport/delivery.mjs')).loadEdition
    window.wasm=new Uint8Array(await (await fetch('/experiments/living/lifeblood/life.wasm')).arrayBuffer())
    window.frames={}
  })
  for await(const line of createInterface({input:process.stdin})){
    const command=JSON.parse(line)
    if(command.action==='version'){
      console.log(JSON.stringify({version:browser.version()}))
      continue
    }
    const result=await page.evaluate(async({action,version,pin})=>{
      const cache=await caches.open('phasepaint-life1')
      const url='/editions/'+version+'/edition.json'
      if(action==='clear'){
        await caches.delete('phasepaint-life1')
        return {}
      }
      if(action==='damage'){
        const info=await (await cache.match('/.phasepaint-life1/manifest/'+pin)).json()
        await cache.put('/.phasepaint-life1/raw/'+info.raw.sha256,new Response('damaged'))
        return {}
      }
      const old=window.active?.draw(71).slice()
      let row
      try{
        row=await window.loadEdition(window.wasm,url,pin)
      }catch(error){
        if(old && !window.active.draw(71).every((v,i)=>v===old[i]))
          return {error:'Current frame changed on failure'}
        return {mode:'rejected',reason:error.message}
      }
      const {program,...receipt}=row
      const pixels=program.draw(71)
      if(window.frames[version] && !pixels.every((v,i)=>v===window.frames[version][i]))
        return {error:'Cached edition changed'}
      window.frames[version]=pixels.slice()
      window.active=program
      return receipt
    },command)
    console.log(JSON.stringify(result))
  }
}finally{await browser.close()}
