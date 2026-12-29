import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {makeDesk} from './current-desk.mjs'

const [folder,report]=process.argv.slice(2)
const temp=mkdtempSync(join(tmpdir(),'edge-review-'))
const html=join(temp,'desk.html'),bad=join(temp,'bad.json')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const {assets}=await makeDesk(folder,report)
  for(const [mutate,match] of [
    [d=>{d.pack='wrong'},/revision/],
    [d=>{d.interfaces[0].worst.pixels[0][0]=-1},/Invalid edge/],
    [d=>{d.interfaces[0].worst.output+=1},/reproduce/]
  ]){
    const data=JSON.parse(readFileSync(report))
    mutate(data)
    writeFileSync(bad,JSON.stringify(data))
    await assert.rejects(makeDesk(folder,bad),match)
  }
  execFileSync(process.execPath,['experiments/signals/current-desk.mjs',folder,html,report])
  const p=await browser.newPage({offline:true,viewport:{width:390,height:880}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.goto(pathToFileURL(html).href)
  await p.waitForSelector('#audit')
  const buttons=p.locator('#reports button')
  assert.equal(await buttons.count(),assets.witnesses.length)
  for(const [i,w] of assets.witnesses.entries()){
    await buttons.nth(i).click()
    await p.waitForFunction(value=>document.querySelector('#seams').textContent.includes(value),
      'original '+w.peak.toFixed(2)+' · edit '+w.peak.toFixed(2))
    assert.equal(await p.evaluate(()=>document.querySelector('#prior').toDataURL()===document.querySelector('#after').toDataURL()),true)
    await p.click('#locate')
  }
  await p.locator('#canvas').press('Enter')
  assert(await p.locator('#witness').isHidden())
  await buttons.first().click()
  await p.waitForSelector('#witness')
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log(assets.witnesses.length,'interfaces, damaged evidence, offline mobile review, stamp and revisit passed')
}finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
