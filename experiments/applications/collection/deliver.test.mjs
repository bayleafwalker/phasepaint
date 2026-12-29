import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'

const here = path => fileURLToPath(new URL(path,import.meta.url))
const fixture = here('../../living/collection.living')
const reed = here('../../living/scene.json')
const read = path => readFileSync(path,'utf8')
function run(...args) {
  const result = spawnSync(process.execPath,[here('./deliver.mjs'),...args],{encoding:'utf8'})
  assert.ifError(result.error)
  assert.equal(result.signal,null)
  return result
}
function ok(...args) {
  const result = run(...args)
  assert.equal(result.status,0,result.stderr)
}
function rejects(pattern,...args) {
  const result = run(...args)
  assert.equal(result.status,1)
  assert.match(result.stderr,pattern)
}
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(),'phasepaint-collection-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  return name => join(dir,name)
}

test('rebuild, edit bindings, verify damage and native switch rollback',t => {
  const path = workspace(t)
  ok('build',path('out'),144,fixture)
  ok('verify',path('out'))
  const index = JSON.parse(read(path('out/index.json')))
  assert.deepEqual(index.entries.map(e => e.id),['north-mole','reed-light'])
  const input = JSON.parse(read(path('out/source/reed-light.json')))
  input.drivers.reverse()
  input.drivers[1].seconds = [160,351]
  writeFileSync(path('edit.json'),JSON.stringify(input))
  ok('build',path('revision'),144,path('edit.json'),path('out/source/north-mole.json'))
  const revised = JSON.parse(read(path('revision/index.json')))
  assert.deepEqual(revised.entries[0],index.entries[0])
  assert.notEqual(revised.entries[1].pack.sha256,index.entries[1].pack.sha256)
  assert.deepEqual(revised.entries[1].clocks[0].seconds,[160,351])
  ok('verify',path('revision'))
  const switchCheck = pattern => {
    const result = spawnSync(process.env.PLAYER || 'phasepaint',['--switch-check','0','1'],{
      env:{...process.env,PP_PACK_DIR:path('out/packs')},encoding:'utf8'})
    assert.equal(result.status,0,result.stderr)
    assert.match(result.stdout+result.stderr,pattern)
  }
  switchCheck(/target clock reset/)
  writeFileSync(path('out/packs/reed-light.qfp.gz'),'torn')
  rejects(/reed-light.qfp.gz/,'verify',path('out'))
  switchCheck(/active scene and clock retained/)
  writeFileSync(path('out/index.json'),'{}')
  rejects(/SHA-256/,'verify',path('out'))
})

test('bad input leaves old gallery intact and no partial output',t => {
  const path = workspace(t)
  ok('build',path('keep'),60,reed)
  rejects(/new output directory/,'build',path('keep'),144,fixture)
  rejects(/Duplicate/,'build',path('new'),144,fixture,reed)
  rejects(/Hz/,'build',path('new'),0,reed)
  for (const [pattern,data] of [
    [/integrity/,read(fixture).replace('reed-light','reel-light')],
    [/failed/,read(reed).replace('"version"', '"version":2,"version"')],
    [/failed/,JSON.stringify({scene:JSON.parse(read(reed)),drivers:[]})],
    [/JSON/,read(fixture).slice(0,-5)],
    [/1048576/,Buffer.alloc(1048577)]
  ]) {
    writeFileSync(path('bad'),data)
    rejects(pattern,'build',path('new'),144,path('bad'))
  }
  ok('build',path('new'),144,fixture)
  ok('verify',path('keep'))
})

test('offline viewer seeks, rolls back, repairs, switches and reopens',async t => {
  const path = workspace(t)
  ok('build',path('out'),144,fixture)
  const browser = await chromium.launch({executablePath:process.env.CHROME})
  t.after(() => browser.close())
  const page = await browser.newPage({offline:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror',error => errors.push(error.message))
  page.on('request',req => { if (!req.url().startsWith('file:')) errors.push(req.url()) })
  const html = read(path('out/index.html'))
  const pack = path('out/packs/reed-light.qfp.gz')
  const encoded = readFileSync(pack).toString('base64')
  writeFileSync(path('damaged.html'),html.replace(encoded,'X'+encoded.slice(1)))
  const open = name => page.goto(pathToFileURL(path(name)).href)
  const at = id => page.waitForSelector('canvas[aria-label="'+id+'"]')
  const seek = async tick => {
    await page.fill('#seek',String(tick))
    await page.click('form button:last-of-type')
    assert.equal(await page.textContent('#now'),tick+' at 144 Hz')
  }
  await open('damaged.html')
  await at('north-mole')
  await seek(288)
  assert.match(await page.textContent('#events'),/passing-light/)
  await page.click('summary')
  await page.waitForFunction(() => document.querySelector('#turns').textContent.includes('turn at 288/720'))
  const pixels = () => page.locator('canvas').evaluate(canvas => canvas.toDataURL())
  const before = await pixels()
  await page.click('nav button:last-child')
  await page.waitForSelector('#repair')
  assert.match(await page.textContent('#status'),/SHA-256/)
  await page.setInputFiles('#file',path('out/packs/north-mole.qfp.gz'))
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Wrong file size'))
  assert.equal(await pixels(),before)
  assert.match(await page.textContent('#now'),/^288 /)
  await page.setInputFiles('#file',pack)
  await at('reed-light')
  assert.match(await page.textContent('#now'),/^0 /)
  await seek(18446744073709551615n)
  await page.click('#next')
  assert.match(await page.textContent('#now'),/^18446744073709551615 /)
  await page.evaluate(() => {
    const [a,b] = document.querySelectorAll('nav button')
    a.click()
    b.click()
  })
  await page.waitForFunction(() => !document.querySelector('#status').textContent)
  await at('reed-light')
  await page.click('#play')
  await page.waitForFunction(() => !document.querySelector('#now').textContent.startsWith('0 '))
  await page.click('#play')
  await page.keyboard.press('ArrowLeft')
  await at('north-mole')
  await page.keyboard.press('ArrowRight')
  await at('reed-light')
  await open('out/index.html')
  await at('north-mole')
  await page.setViewportSize({width:360,height:720})
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  writeFileSync(path('stale.html'),html.replace('"hz":144','"hz":145'))
  await open('stale.html')
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Damaged collection index'))
  assert.deepEqual(errors,[])
})

test('private archive recovers driver order, linked rig, take and exact Blood edition',async t=>{
  const {dusk}=await import('../../living/rig/dusk.mjs')
  const {identity,recorder}=await import('../../living/direction.mjs')
  const path=workspace(t),doc=dusk()
  const archive=(...args)=>spawnSync(process.execPath,[here('./archive.mjs'),...args],{encoding:'utf8'})
  writeFileSync(path('rig'),JSON.stringify(doc))
  writeFileSync(path('scene'),JSON.stringify(doc.scene))
  ok('build',path('edition'),144,path('scene'))
  const rec=recorder(doc.scene,await identity(doc.scene))
  rec.append(0,{wind:[1n,4n]})
  writeFileSync(path('take'),JSON.stringify(rec.finish()))
  const save=archive('save',path('edition'),path('artist.ppa'),path('rig'),path('take'))
  assert.equal(save.status,0,save.stderr)
  const before=read(path('edition/index.json'))
  writeFileSync(path('edition/source/evening-bell.json'),'damaged')
  const restore=archive('restore',path('artist.ppa'),path('new'))
  assert.equal(restore.status,0,restore.stderr)
  assert.equal(read(path('new/edition/index.json')),before)
  assert.equal(read(path('new/work/0-evening-bell.rig.json')),read(path('rig')))
  assert.equal(read(path('new/work/1-evening-bell.take.json')),read(path('take')))
  const work=spawnSync(process.execPath,[here('./archive.mjs'),'recover-work',path('artist.ppa'),path('only')],{env:{...process.env,PLAYER:path('absent')}})
  assert.equal(work.status,0)
  assert.equal(read(path('only/work/0-evening-bell.rig.json')),read(path('rig')))
  const bad=readFileSync(path('artist.ppa'));bad[6]^=1
  writeFileSync(path('bad'),bad)
  assert.match(archive('restore',path('bad'),path('fail')).stderr,/digest mismatch/)
  assert.match(archive('restore',path('artist.ppa'),path('new')).stderr,/new restore directory/)
  doc.scene.layers[0].color='#bb0033'
  writeFileSync(path('rig'),JSON.stringify(doc))
  assert.match(archive('save',path('new/edition'),path('stale'),path('rig')).stderr,/Wrong rig revision/)
})
