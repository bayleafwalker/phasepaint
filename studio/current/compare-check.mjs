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
  assert.equal(await c.locator('#changed').innerText(),count+' changed pixels')
  assert(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  console.log(count,'changed pixels, both sides, highlight and mismatch rejection passed')
}finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
