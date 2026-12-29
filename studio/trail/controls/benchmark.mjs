// Alternate full and retained passes on one decoded scene. Includes tile
// transfer into JS and Canvas submission. No claims about presentation time.
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  await page.goto(new URL('CREDIT.txt',process.env.WAYMARKS_URL??'http://127.0.0.1:4878/').href)
  const rows=await page.evaluate(async()=>{
    const {openTiles}=await import('/edition.mjs')
    const {open}=await import('/core.mjs')
    const {get}=await import('/host.mjs')
    const {plan}=await import('/present.mjs')
    const canvas=document.createElement('canvas')
    canvas.width=3840;canvas.height=2160
    canvas.dataset.ground=''
    canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    document.body.replaceChildren(canvas)
    const {ctx,tiles,w,h,close}=await openTiles(await get('edition.pt'),{canvas,get,open,patches:true})
    const digest=async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,3840,2160).data)))
    const rows=[]
    for(const rain of [3,0,1,2]){
      const hidden=['mist','shower','drops'].slice(rain)
      const times=[[],[]],areas=[0,0],calls=[0,0]
      for(let round=0;round<4;round++){
        let ref
        for(const retained of round%2?[1,0]:[0,1]){
          for(let j=-3;j<24;j++){
            const req={sample:(round*853+j+3600)%3600,hidden}
            if(rain===0)req.phases={walk:[617,3600]}
            const start=performance.now()
            for(const [i,tile] of tiles.entries()){
              const patch=retained?tile.renderer.patch(req):null
              const data=patch?.rgba??tile.renderer.draw(req)
              tile.image??=new ImageData(data,w,h)
              if(tile.image.data!==data)throw Error('Borrowed buffer changed')
              for(const box of retained?plan(patch,w,h):[[0,0,w,h]]){
                ctx.putImageData(tile.image,i%3*w,Math.floor(i/3)*h,...box)
                if(j>=0){
                  areas[retained]+=box[2]*box[3]
                  calls[retained]++
                }
              }
            }
            if(j>=0)times[retained].push(performance.now()-start)
          }
          const hash=await digest()
          if(ref&&String(hash)!==String(ref))throw Error('Last frame mismatch')
          ref=hash
        }
      }
      for(const [i,t] of times.entries()){
        t.sort((a,b)=>a-b)
        rows.push({rain,mode:i?'retained':'full',samples:t.length,median:t[48],p95:t[91],
          meanPixels:areas[i]/t.length,meanCalls:calls[i]/t.length})
      }
    }
    close()
    return rows
  })
  assert.equal(rows.length,8)
  for(const row of rows)assert(row.samples===96&&row.meanPixels>0&&row.meanPixels<=8294400)
  console.log(JSON.stringify({version:browser.version(),rows},null,2))
}finally{await browser.close()}
