// Run from any working directory with a live export as the argument.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')

;(async()=>{
  const root=resolve(process.argv[2])
  const file=name=>readFileSync(resolve(root,name))
  const spec=JSON.parse(file('camera.json'))
  const sha=b=>createHash('sha256').update(b).digest('hex')
  assert.equal(sha(file('index.html')),spec.viewer)
  assert.equal(sha(file('demo.qfp.gz')),spec.pack)
  const b=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const p=await b.newPage({offline:true})
    p.setDefaultTimeout(5000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto(pathToFileURL(resolve(root,'index.html')).href)
    await p.waitForFunction(()=>!document.querySelector('fieldset').disabled)
    const hashes=await p.evaluate(async()=>{
      const $=id=>document.getElementById(id)
      const canvas=$('view'),ctx=canvas.getContext('2d',{willReadFrequently:true})
      const hashes=[]
      for(let t=0;t<=+$('time').max;t++){
        $('time').value=t
        for(let c=0;c<=+$('angle').max;c++){
          $('angle').value=c
          $('angle').dispatchEvent(new Event('input'))
          const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
          const rgb=new Uint8Array(canvas.width*canvas.height*3)
          for(let i=0,j=0;i<pixels.length;i++){
            if(i%4!==3)rgb[j++]=pixels[i]
            else if(pixels[i]!==255)throw Error('Non-opaque coverage')
          }
          const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',rgb))
          hashes.push(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join(''))
        }
      }
      return hashes
    })
    assert.deepEqual(hashes,spec.rgb)
    const centre=String(spec.cameras.length>>1)
    await p.click('#centre')
    assert.equal(await p.inputValue('#angle'),centre)
    await p.locator('#view').press('ArrowRight')
    assert.equal(+await p.inputValue('#angle'),+centre+1)
    const box=await p.locator('#view').boundingBox()
    await p.mouse.click(box.x+2,box.y+2)
    assert.equal(await p.inputValue('#zoom'),'3')
    await p.mouse.move(box.x+30,box.y+8)
    await p.mouse.down()
    await p.mouse.move(box.x+box.width-10,box.y+8)
    await p.mouse.up()
    assert.equal(+await p.inputValue('#angle'),spec.cameras.length-1)
    await p.locator('#view').press('Home')
    assert.equal(await p.inputValue('#zoom'),'1')
    if(spec.frames>1){
      await p.click('#play')
      await p.waitForFunction(end=>+document.querySelector('#time').value!==end,spec.frames-1)
      await p.click('#play')
      assert.equal(await p.innerText('#play'),'Play')
    }
    await p.setViewportSize({width:360,height:720})
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const page=file('index.html').toString()
    await p.goto('about:blank')
    // Use a mock secure origin for crypto.subtle on a disconnected machine.
    await p.route('https://broken.test/**',r=>r.fulfill({contentType:'text/html',
      body:page.replace(spec.pack,'0'.repeat(64))}))
    await p.goto('https://broken.test/')
    await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('damaged'))
    assert.ok(await p.locator('#angle').isDisabled())
    assert.deepEqual(errors,[])
    console.log(hashes.length+' views match the stage, input, mobile and damaged pack checks passed')
  }finally{await b.close()}
})()
