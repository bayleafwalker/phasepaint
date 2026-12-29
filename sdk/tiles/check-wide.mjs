import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  for(const port of process.argv.slice(2)){
    const size={width:3440,height:1440}
    const page=await browser.newPage({viewport:size,screen:size,reducedMotion:'reduce'})
    await page.goto('http://127.0.0.1:'+port+'/')
    await page.waitForFunction(()=>!document.querySelector('#play').disabled)
    await page.click('#full')
    await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('canvas'))
    const style=()=>page.locator('canvas').evaluate(c=>{
      const s=getComputedStyle(c)
      return [c.clientWidth,c.clientHeight,s.objectFit,s.backgroundImage]
    })
    console.log(port,await style())
    assert.deepEqual(await style(),[3440,1440,'cover','none'])
    // Capture only the areas formerly showing the poster. Test both a real
    // seek and a solid colour control, since a quiet corner may hold still.
    async function sides(){
      const result=[]
      for(const x of [0,3000])result.push(await page.screenshot({clip:{x,y:0,width:440,height:1440}}))
      return result
    }
    const before=await sides()
    await page.locator('input').evaluate(input=>{input.value=617;input.dispatchEvent(new Event('input'))})
    const after=await sides()
    console.log('side regions changed on seek',after.map((b,i)=>!b.equals(before[i])))
    await page.locator('canvas').evaluate(c=>{
      const ctx=c.getContext('2d')
      ctx.fillStyle='#336699';ctx.fillRect(0,0,c.width,c.height)
    })
    const control=await sides()
    for(let i=0;i<2;i++)assert(!control[i].equals(after[i]))
    await page.mouse.click(1800,720)
    assert.deepEqual(await style(),[3440,1440,'contain','none'])
    await page.keyboard.press('f')
    assert.deepEqual(await style(),[3440,1440,'cover','none'])
    await page.evaluate(()=>document.exitFullscreen())
    await page.close()
  }
}finally{await browser.close()}
