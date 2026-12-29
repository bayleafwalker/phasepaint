import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {bundle} from './bundle.mjs'

const [current,prior,wrong]=process.argv.slice(2)
const dir=mkdtempSync(join(tmpdir(),'river-compare-'))
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  await assert.rejects(bundle(current,wrong),/identical dimensions and clock schedules/)
  const pages=[]
  for(const [name,...files] of [['old',prior],['new',current],['both',current,prior]]){
    const path=join(dir,name+'.html')
    execFileSync(process.execPath,['studio/current/edition.mjs',files[0],path,...files.slice(1)])
    const tab=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:390,height:840}})
    tab.setDefaultTimeout(5000)
    await tab.goto(pathToFileURL(path).href)
    await tab.waitForSelector('main')
    await tab.selectOption('#light','120')
    await tab.click('#hold0')
    await tab.click('#later')
    await tab.locator('#day').fill('67345')
    pages.push(tab)
  }
  const [a,b,c]=pages
  const pixels=page=>page.locator('#water').evaluate(w=>new Uint8Array(
    w.getContext('2d').getImageData(0,0,w.width,w.height).data.buffer).toBase64()).then(v=>Buffer.from(v,'base64'))
  const left=await pixels(a),right=await pixels(b)
  assert.notDeepEqual(left,right)
  await c.locator('#part').fill('100')
  assert((await pixels(c)).equals(left))
  await c.locator('#part').fill('0')
  assert((await pixels(c)).equals(right))
  await c.click('#diff')
  const expected=Buffer.from(right)
  let count=0
  for(let i=0;i<left.length;i+=4)if(left.readUInt32LE(i)!==right.readUInt32LE(i)){
    expected.set([255,218,139,255],i);count++
  }
  assert((await pixels(c)).equals(expected))
  assert.equal(await c.locator('#changed').innerText(),count+(count===1?' changed pixel':' changed pixels'))
  const [w,h]=await c.locator('#water').evaluate(el=>[el.width,el.height])
  const contrast=(bytes,i,j)=>Math.hypot(...[0,1,2].map(k=>bytes[i*4+k]-bytes[j*4+k]))/Math.sqrt(3)
  for(const [button,sign] of [['stronger',1],['softer',-1]]){
    await c.click('#'+button)
    const description=await c.locator('#edge').innerText()
    let max=0
    for(let i=0;i<w*h;i++){
      for(const j of [i+1,i+w]){
        if(j>=w*h||j===i+1&&j%w===0)continue
        max=Math.max(max,sign*(contrast(right,i,j)-contrast(left,i,j)))
      }
    }
    if(!max){assert.match(description,/No such change/);continue}
    const [,x,y,d]=description.match(/\((\d+), (\d+)\) to (right|below)/)
    const i=+y*w+(+x),j=i+(d==='right'?1:w)
    assert(Math.abs(sign*(contrast(right,i,j)-contrast(left,i,j))-max)<1e-8)
    for(const [id,pixels] of [['oldCrop',left],['newCrop',right]]){
      const center=await c.locator('#'+id).evaluate(el=>[...el.getContext('2d').getImageData(12,8,1,1).data])
      assert.deepEqual(center,[...pixels.subarray(i*4,i*4+4)])
    }
  }
  await c.locator('#water').click({position:{x:0,y:0}})
  assert.match(await c.locator('#edge').innerText(),/\(0, 0\)/)
  const axis=await c.locator('#contact').getAttribute('data-axis')
  await c.click('#otherAxis')
  assert.notEqual(await c.locator('#contact').getAttribute('data-axis'),axis)
  assert((await pixels(c)).equals(expected))
  await c.click('#compare')
  assert(await c.locator('#contact').isHidden())
  await c.click('#compare')
  const file=c.waitForEvent('download')
  await c.click('#save')
  const saved=JSON.parse((await import('node:fs')).readFileSync(await (await file).path()))
  assert.equal(saved.contact.index,0)
  const apply=data=>c.locator('#file').setInputFiles({name:'pick.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
  const picked=await c.locator('#edge').innerText()
  await c.click('#otherAxis')
  const changed=await c.locator('#edge').innerText()
  assert.notEqual(changed,picked)
  await apply({...saved,contact:{index:w-1,step:1}})
  await c.locator('#warning').waitFor({state:'visible'})
  assert.equal(await c.locator('#edge').innerText(),changed)
  await apply(saved)
  await c.locator('#warning').waitFor({state:'hidden'})
  assert.equal(await c.locator('#edge').innerText(),picked)
  assert(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  console.log(count,'changed pixels, both sides, highlight and mismatch rejection passed')
}finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
