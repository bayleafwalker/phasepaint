import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {inspectRevision,correspondences,projectView} from './revision.mjs'

const shape={width:2,height:1,layers:[{id:'one',color:'pink',path:[[0,1]]}]}
assert.throws(()=>correspondences(shape,{...shape,width:3}),/dimensions/)
const two={...shape,layers:['a','b'].map(id=>({...shape.layers[0],id,color:'red'}))}
const [a,b]=correspondences(shape,two)
const meta=(input,groups)=>({names:input.layers.map(l=>l.id),groups,
  program:{layers:groups.map(()=>({clock:null}))}})
const match=(old,next)=>inspectRevision(old,next,1n,1n,[]).rows[0]
assert.equal(match(meta(shape,a),meta(two,b)).status,'ambiguous')
assert.equal(match(meta(two,b),meta(shape,a)).status,'ambiguous')
assert.equal(match(meta(shape,a),meta(two,[1,1])).status,'unmatched')
assert.throws(()=>projectView({drivers:[{}]},{drivers:[{},{}]},[[0,1,true]],[0,0]),/distinct/)

const temp=mkdtempSync(join(tmpdir(),'compare-editions-'))
const file=join(temp,'crossing.html')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const run=(script,...args)=>execFileSync(process.execPath,['studio/reveal/'+script,...args])
  run('editions.mjs',file)
  const tab=await browser.newPage({offline:true,viewport:{width:320,height:680}})
  tab.setDefaultTimeout(5000)
  const errors=[]
  tab.on('pageerror',e=>errors.push(e.message))
  const el=id=>tab.locator('#'+id)
  const download=async id=>{
    const awaited=tab.waitForEvent('download')
    await el(id).click()
    return readFileSync(await (await awaited).path())
  }
  await tab.goto(pathToFileURL(file).href)
  await tab.waitForSelector('#changes li')
  assert.match(await el('changes').innerText(),/egret · possible rename · heron/)
  assert.match(await el('oldTime').innerText(),/96 of 5184/)
  assert.match(await el('newTime').innerText(),/never/)
  assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await el('visit').click()
  assert.match(await el('difference').innerText(),/Sample [0-9]+ · [1-9]/)
  await el('seek').fill('9007199254740993')
  await el('plus').click()
  assert.equal(await el('seek').inputValue(),'9007199254740994')
  await el('seek').fill('18446744073709551615')
  await el('go').click()
  assert.match(await el('difference').innerText(),/Sample 18446744073709551615/)
  await el('plus').click()
  assert.match(await el('difference').innerText(),/Enter a sample/)
  await el('still').click()
  assert.match(await el('difference').innerText(),/Saved pose/)
  const fields=tab.locator('#assignments select')
  await fields.first().selectOption('0')
  assert.match(await el('message').innerText(),/distinct/)
  assert.equal(await fields.first().inputValue(),'2')
  await fields.first().selectOption('')
  assert.match(await el('dropped').innerText(),/glint/)
  await el('example').click()
  const adjustments=tab.locator('#repairs button')
  assert.equal(await adjustments.count(),2)
  assert.match(await adjustments.first().innerText(),/flight .*253\/1296/)
  await adjustments.first().click()
  await tab.waitForFunction(()=>document.querySelector('#impacts').textContent.includes('lamp · 0 → 4'))
  await el('duration').check()
  assert.match(await adjustments.first().innerText(),/flight .*276\/1296/)
  await adjustments.first().click()
  await tab.waitForFunction(()=>document.querySelector('#impacts').textContent.includes('lamp · 0 → 96'))
  assert.match(await el('adjustment').innerText(),/Sample 984/)
  const repaired=await download('adjustPack')
  const original=await download('old'),revised=await download('save'),pack=await download('pack')
  const view=JSON.parse(revised)
  assert.deepEqual(view.turns,JSON.parse(original).turns.reverse())
  assert.notEqual(view.identity,JSON.parse(original).identity)
  await el('file').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:revised})
  await tab.waitForFunction(()=>document.querySelector('#message').textContent.includes('earlier painting'))
  assert.deepEqual(await download('old'),original)
  await el('file').setInputFiles({name:'good.json',mimeType:'application/json',buffer:original})
  await tab.waitForFunction(()=>document.querySelector('#message').textContent.startsWith('Pixel'))
  writeFileSync(join(temp,'demo.qfp.gz'),pack)
  const program=await openProgram(readFileSync('experiments/living/lifeblood/life.wasm'),gunzipSync(pack))
  const turns=view.turns.map(t=>t.slice(0,2))
  const mask=program.stackAtPhases(turns,80,43)
  const native=execFileSync(process.env.PLAYER,['--stack-phases','demo','80','43',...turns.flat().map(String)],
    {env:{...process.env,PP_PACK_DIR:temp,PP_EVENT_LOG:''}})
  assert.equal(mask,native.readBigUInt64LE())
  const pair=bits=>bits.toString(2).split('').reverse().flatMap((b,i)=>b==='1'?[i]:[]).slice(-2).join('/')
  for(let t=0;t<5184;t++)assert.notEqual(pair(program.stackAtPhases([[t,192],[t+324,1296],[t,1296]],80,43)),pair(mask))
  const fixed=await openProgram(readFileSync('experiments/living/lifeblood/life.wasm'),gunzipSync(repaired))
  const expected=program.copyProgram()
  new DataView(expected.buffer,expected.byteOffset).setUint32(52,600,true)
  assert.deepEqual(fixed.copyProgram(),expected)
  let hits=0
  for(let t=0;t<5184;t++)if(pair(fixed.stackAtPhases([[t,192],[t+600,1296],[t,1296]],80,43))===pair(mask))hits++
  assert.equal(hits,96)
  const sub=join(temp,'patched')
  const {mkdirSync}=await import('node:fs')
  mkdirSync(sub)
  writeFileSync(join(sub,'demo.qfp.gz'),repaired)
  const input=Buffer.alloc(8)
  input.writeBigUInt64LE(984n)
  const crop=execFileSync(process.env.PLAYER,['--sample-stream','demo','1','0','0',String(fixed.width),String(fixed.height)],
    {input,env:{...process.env,PP_PACK_DIR:sub,PP_EVENT_LOG:''}})
  assert.deepEqual(crop,Buffer.from(fixed.draw(984)))
  const inspector=join(temp,'inspector.html')
  run('build.mjs',inspector)
  await tab.goto(pathToFileURL(inspector).href)
  await tab.waitForSelector('#pairs button')
  await el('file').setInputFiles(join(temp,'demo.qfp.gz'))
  await tab.waitForFunction(()=>document.querySelector('#status').textContent.includes('Imported pack'))
  await el('state').setInputFiles({name:'revised.json',mimeType:'application/json',buffer:revised})
  await tab.waitForFunction(()=>document.querySelector('#position').textContent.includes('43'))
  assert.equal(await tab.locator('#clocks input[type=checkbox]').last().isChecked(),true)
  assert.deepEqual(errors,[])
  console.log('Reordered clocks, ambiguous matches, unreachable crossing, 5184 samples, native stack, offline save and reload passed')
}finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
