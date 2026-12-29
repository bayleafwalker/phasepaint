import {archive,replay,capture} from './gestures.mjs'
import {createHistory} from '../../experiments/living/edit.mjs'
import {stroke,isolateMark} from './mark.mjs'
import {glasswater,drivers} from '../../experiments/living/crossing/glasswater.mjs'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {openSync,closeSync,mkdirSync,mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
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
  assert(await el('brush').isHidden())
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
  const edited=await download('adjustSource')
  const source=JSON.parse(edited)
  assert.deepEqual(source.drivers.find(d=>d.id==='flight').offset,[25,54])
  assert.match(await el('runs').innerText(),/4 visits · 24 to 24 consecutive/)
  assert.match(await el('events').innerText(),/No event timing changes/)
  const path=join(temp,'adjusted.json')
  writeFileSync(path,edited)
  const fd=openSync(path,'r')
  try{
    const pack=execFileSync(process.env.PLAYER,['--compile','144'],{stdio:[fd,'pipe','pipe']})
    assert.deepEqual(gunzipSync(pack),gunzipSync(repaired))
  }finally{closeSync(fd)}
  await adjustments.last().click()
  await tab.waitForFunction(()=>document.querySelector('#events').textContent.includes('lantern-pause'))
  assert.match(await el('events').innerText(),/216 of 1296 samples · first 336/)
  assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))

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
  mkdirSync(sub)
  writeFileSync(join(sub,'demo.qfp.gz'),repaired)
  const input=Buffer.alloc(8)
  input.writeBigUInt64LE(984n)
  const crop=execFileSync(process.env.PLAYER,['--sample-stream','demo','1','0','0',String(fixed.width),String(fixed.height)],
    {input,env:{...process.env,PP_PACK_DIR:sub,PP_EVENT_LOG:''}})
  assert.deepEqual(crop,Buffer.from(fixed.draw(984)))
  // A custom review carries a digest instead of embedding the original author file.
  source.drivers.find(d=>d.id==='flight').offset=[1,4]
  const custom=join(temp,'review.html'),inputFile=join(temp,'revision.json')
  writeFileSync(inputFile,JSON.stringify(source))
  const earlier=join(temp,'earlier.json')
  writeFileSync(earlier,JSON.stringify({scene:glasswater(),drivers}))
  run('editions.mjs',custom,earlier,inputFile)
  assert(!readFileSync(custom,'utf8').includes('"coverage":'))
  await tab.goto(pathToFileURL(custom).href)
  await tab.waitForFunction(()=>document.querySelector('#message').textContent.startsWith('Ready'))
  await el('inspect').click()
  assert.match(await el('initialDifference').innerText(),/pixels differ at zero phase/)
  assert(JSON.parse(await download('old')).turns.every(([n,d,pin])=>n===0&&d===1&&!pin))
  await el('file').setInputFiles({name:'pick.json',mimeType:'application/json',buffer:original})
  await el('duration').check()
  await adjustments.first().click()
  await el('adjustSource').waitFor({state:'visible'})
  await el('sourceFile').setInputFiles(path)
  await tab.waitForFunction(()=>document.querySelector('#notice').textContent.includes('exact revised'))
  const awaited=tab.waitForEvent('download')
  await el('sourceFile').setInputFiles(inputFile)
  assert.deepEqual(readFileSync(await (await awaited).path()),edited)
  source.scene.layers.find(l=>l.id==='lamp').rect[0]+=6
  const moved=join(temp,'moved.html')
  writeFileSync(inputFile,JSON.stringify(source))
  run('editions.mjs',moved,earlier,inputFile)
  await tab.goto(pathToFileURL(moved).href)
  await tab.waitForFunction(()=>document.querySelector('#message').textContent.startsWith('Ready'))
  await el('file').setInputFiles({name:'pick.json',mimeType:'application/json',buffer:original})
  await el('track').selectOption({label:'lamp → lamp'})
  assert.match(await el('tracking').innerText(),/identical translated shape .*86, 43/)
  assert.match(await el('newStack').innerText(),/lamp/)
  assert.equal(JSON.parse(await download('save')).x,86)
  await el('visit').click()
  assert.match(await el('difference').innerText(),/Sample 324/)
  await el('after').click({position:{x:1,y:1}})
  assert.match(await el('tracking').innerText(),/Author placed/)
  assert.equal(JSON.parse(await download('save')).x,0)
  assert.match(await el('difference').innerText(),/of 81 pixels/)
  await el('track').selectOption('')
  assert.equal(JSON.parse(await download('save')).x,80)
  assert.deepEqual(await download('old'),original)
  const inspector=join(temp,'inspector.html')
  run('build.mjs',inspector)
  await tab.goto(pathToFileURL(inspector).href)
  await tab.waitForSelector('#pairs button')
  await el('file').setInputFiles(join(temp,'demo.qfp.gz'))
  await tab.waitForFunction(()=>document.querySelector('#status').textContent.includes('Imported pack'))
  await el('state').setInputFiles({name:'revised.json',mimeType:'application/json',buffer:revised})
  await tab.waitForFunction(()=>document.querySelector('#position').textContent.includes('43'))
  assert.equal(await tab.locator('#clocks input[type=checkbox]').last().isChecked(),true)
  // One dot joins a split row in each of three poses. At first a shutter
  // covers it, then the background matches it, then the dot becomes visible.
  const markSource={scene:{version:2,id:'shutter',width:8,height:4,events:[],
    clocks:[{id:'motion'}],layers:[
      {id:'field',kind:'plate',rect:[0,0,8,4],color:'#232324'},
      {id:'back',kind:'plate',rect:[2,1,1,1],color:'#00ff00'},
      {id:'leaf',kind:'pose',rect:[0,1,3,1],clock:'motion',path:[[0,0],[1,0],[2,0]],
        coverage:btoa('\xff\x00\xff'),color:'#00ff00'},
      {id:'screen',kind:'plate',rect:[1,1,1,1],color:'#ffffff'}]},
    drivers:[{id:'motion',seconds:[1,1],offset:[0,1]}]}
  assert.throws(()=>stroke(markSource,'leaf',[3,0]),/outside/)
  assert.throws(()=>stroke(markSource,'leaf',[0,0,2,0]),/at least one/)
  const mixed=structuredClone(stroke(markSource,'leaf',[1,0]))
  mixed.scene.layers.at(-1).color='#aabbcc'
  assert.equal(isolateMark(markSource,mixed),null)
  const markFile=join(temp,'stroke.html'),painted=join(temp,'painted.json')
  writeFileSync(earlier,JSON.stringify(markSource))
  run('mark.mjs',earlier,painted,'leaf','1','0','1','0')
  run('editions.mjs',markFile,earlier,painted)
  await tab.goto(pathToFileURL(markFile).href)
  await el('inspect').click()
  assert.match(await el('ink').innerText(),/1 added and 0 erased mask pixels · 6 → 3 spans across 3 poses .*6 removed, 3 introduced/)
  assert.match(await el('cost').innerText(),/bytes \(-24\) · gzip/)
  const compiled=await download('pack')
  const sizes=(await el('cost').innerText()).match(/→ (\d+) bytes/g)
  assert.deepEqual(sizes,[gunzipSync(compiled).length,compiled.length].map(n=>'→ '+n+' bytes'))
  assert.match(await el('visibility').innerText(),/0 changed colour · 0 same colour · 1 covered/)
  assert.equal(JSON.parse(await download('old')).x,1)
  await el('seek').fill('48')
  await el('go').click()
  assert.match(await el('visibility').innerText(),/0 changed colour · 1 same colour · 0 covered/)
  await el('seek').fill('96')
  await el('go').click()
  assert.match(await el('visibility').innerText(),/1 changed colour · 0 same colour · 0 covered/)
  assert.match(await el('difference').innerText(),/1 of 32 pixels differ/)
  assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  // The third touch survives two cancelling toggles. A separate layer
  // removes the old occluder and paints over the retimed position.
  const strokes=[['leaf',[1,0,1,0]],['leaf',[1,0]],['leaf',[1,0]],['screen',[0,0,2,0]]]
  Object.assign(markSource.scene.layers.at(-1),{kind:'mask',rect:[1,1,3,1],coverage:btoa('\xff\x00\x00')})
  assert.throws(()=>replay(markSource,[]),/gestures/)
  assert.throws(()=>replay(markSource,[['leaf',[3,0]]]),/outside/)
  assert.throws(()=>replay(markSource,Array(129).fill(strokes[0])),/128/)
  const list=join(temp,'list.json'),batch=join(temp,'batch'),timed=join(temp,'timed')
  const recovered=join(temp,'recovered')
  writeFileSync(list,JSON.stringify(strokes))
  writeFileSync(earlier,JSON.stringify(markSource))
  run('gestures.mjs',batch,'start',earlier,list)
  const captured=join(temp,'captured')
  run('gestures.mjs',captured,'capture',earlier,join(batch,'current.edits'))
  assert.deepEqual(readFileSync(join(batch,'current.json')),readFileSync(join(captured,'current.json')))
  assert.equal(archive(join(captured,'gestures.json')).gestures.length,4)
  const other=createHistory(markSource.scene)
  other.apply('leaf',{color:'#123456'})
  await assert.rejects(capture(markSource,await other.checkpoint()),/outside mask/)
  const saved=join(batch,'gestures.json')
  const damaged=JSON.parse(readFileSync(saved))
  damaged.payload.gestures.pop()
  writeFileSync(list,JSON.stringify(damaged))
  assert.throws(()=>archive(list),/Damaged/)
  const final=JSON.parse(readFileSync(join(batch,'current.json')))
  final.drivers[0].offset=[2,3]
  writeFileSync(painted,JSON.stringify(final))
  run('gestures.mjs',timed,'resume',saved,'--retime',painted)
  run('gestures.mjs',recovered,'resume',join(timed,'gestures.json'))
  assert.deepEqual(readFileSync(join(timed,'current.edits')),readFileSync(join(recovered,'current.edits')))
  assert.deepEqual(JSON.parse(readFileSync(join(recovered,'current.json'))),final)
  const history=createHistory(markSource.scene)
  await history.recover(readFileSync(join(recovered,'current.edits'),'utf8'))
  assert.equal(history.stats.undo,4)
  for(let i=0;i<4;i++)history.undo()
  assert.deepEqual(history.scene,markSource.scene)
  await tab.goto(pathToFileURL(join(recovered,'compare.html')).href)
  await el('inspect').click()
  const rows=tab.locator('#strokes li')
  assert.equal(await rows.count(),4)
  assert.match(await rows.nth(0).innerText(),/1 cancelled/)
  assert.match(await rows.nth(1).innerText(),/1 cancelled/)
  assert.match(await rows.nth(2).innerText(),/Visible when applied 0 → 1 · visible at end 1 → 0 · 0 cancelled · 1 covered/)
  assert.match(await rows.nth(3).innerText(),/visible at end 2 → 2/)
  await el('seek').fill('48')
  await el('go').click()
  assert.match(await rows.nth(2).innerText(),/visible at end 0 → 1/)
  await el('seek').fill('18446744073709551615')
  await el('go').click()
  assert.match(await el('sequenceTime').innerText(),/18446744073709551615/)
  const bytes=await download('pack')
  const nativeFolder=join(temp,'gestures-native')
  mkdirSync(nativeFolder)
  writeFileSync(join(nativeFolder,'demo.qfp.gz'),bytes)
  const engine=await openProgram(readFileSync('experiments/living/lifeblood/life.wasm'),gunzipSync(bytes))
  for(const sample of [0n,48n,96n,0x1fffffffffffffn]){
    const query=Buffer.alloc(8)
    query.writeBigUInt64LE(sample)
    const actual=execFileSync(process.env.PLAYER,['--sample-stream','demo','1','0','0','8','4'],
      {input:query,env:{...process.env,PP_PACK_DIR:nativeFolder,PP_EVENT_LOG:''}})
    assert.deepEqual(actual,Buffer.from(engine.draw(sample)))
  }
  // The native sample stream accepts 53-bit positions. Evaluate the full
  // u64 witness using the exact phase CLI and the authored 2/3 offset.
  const end=0xffffffffffffffffn
  const byPhase=execFileSync(process.env.PLAYER,['--draw-phases','demo',String((end+96n)%144n),'144'],
    {env:{...process.env,PP_PACK_DIR:nativeFolder,PP_EVENT_LOG:''}})
  assert.deepEqual(byPhase,Buffer.from(engine.draw(end)))
  assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Reordered clocks, ambiguous matches, unreachable crossing, 5184 samples, native stack, adjusted source recompilation, changed events, offline save and reload, covered and exposed brush cost, multi-stroke retiming and recovery passed')
}finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
