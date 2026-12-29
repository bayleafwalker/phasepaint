const assert = require('node:assert/strict')
const {chromium} = require('playwright')
const {join,resolve} = require('node:path')
const {pathToFileURL} = require('node:url')
const fs = require('node:fs')

;(async()=>{
  const root=resolve(process.argv[2])
  const file=name=>join(root,name)
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({offline:true})
    page.setDefaultTimeout(15000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const open=async name=>{
      await page.goto(pathToFileURL(file(name+'.html')).href)
      await page.waitForSelector('main')
    }
    const save=async(id,name)=>{
      const action=page.waitForEvent('download')
      await page.click('#'+id)
      await (await action).saveAs(file(name+'.html'))
      return fs.statSync(file(name+'.html')).size
    }
    const image=()=>page.locator('#edit').evaluate(c=>c.toDataURL())
    const change=async budget=>{
      await page.selectOption('#fraction',String(budget))
      await page.click('#recover')
    }
    const score=()=>page.innerText('#reading')
    const digests=()=>page.evaluate(async()=>{
      const hashes=[],scrub=document.querySelector('#scrub')
      const canvas=document.querySelector('#edit'),ctx=canvas.getContext('2d')
      for(let t=0;t<=Number(scrub.max);t++){
        scrub.value=t
        scrub.dispatchEvent(new Event('input'))
        const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data
        hashes.push(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)).toHex())
      }
      return hashes
    })
    await open('compact')
    const source=await page.locator('#source').boundingBox()
    await page.click('#box')
    await page.mouse.move(source.x+source.width*.25,source.y+source.height*.25)
    await page.mouse.down()
    await page.mouse.move(source.x+source.width*.63,source.y+source.height*.7)
    await page.mouse.up()
    assert.equal(await page.locator('#mark option:checked').innerText(),'Detail 1')
    await page.selectOption('#mark',{label:'Falling water'})
    const initial=await score()
    await page.click('#locate')
    const raw=await image()
    await save('send','original-player')
    for(const level of [10,25,50,100]){
      await change(level)
      const current=await image()
      assert.notEqual(current,raw)
      await page.check('#before')
      assert.equal(await image(),raw)
      await page.uncheck('#before')
      await page.waitForFunction(()=>document.querySelector('#detailCost').textContent.includes('indexes'))
      const cost=await page.innerText('#detailCost')
      const actual=await save('send','player'+level)
      assert.ok(cost.includes('→ '+actual+' bytes'),cost)
      await save('save','detail'+level)
      console.log(level,await score(),cost)
    }
    assert.match(await score(),/change RMSE 0.00 /)
    await change(0)
    assert.equal(await score(),initial)
    await page.click('#undo')
    assert.match(await score(),/change RMSE 0.00 /)
    for(const level of [10,25,50,100]){
      await open('detail'+level)
      assert.ok(await page.locator('#mark option').filter({hasText:'Detail 1'}).count())
      const expected=await digests()
      fs.writeFileSync(file('poses'+level+'.json'),JSON.stringify(expected))
      await open('player'+level)
      assert.deepEqual(await digests(),expected)
    }
    const html=fs.readFileSync(file('player100.html'),'utf8')
    for(const [name,mutate] of [
      ['invalid sequence',r=>r.detail=[0,0]],
      ['missing samples',r=>delete r.repair],
      ['short samples',r=>r.repair=require('node:zlib').deflateSync(Buffer.from([0])).toString('base64')],
      ['excess samples',r=>r.repair=require('node:zlib').deflateSync(Buffer.alloc(32*3*r.detail.length+1)).toString('base64')]
    ]){
      const broken=html.replace(/(<script id="reel" type="application\/json">)([^<]+)/,(_,tag,text)=>{
        const doc=JSON.parse(text)
        mutate(doc.regions.find(row=>row.detail?.length))
        return tag+JSON.stringify(doc)
      })
      fs.writeFileSync(file('broken.html'),broken)
      await page.goto(pathToFileURL(file('broken.html')).href)
      await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Cannot open reel'))
      assert.equal(await page.isVisible('main'),false,name)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
