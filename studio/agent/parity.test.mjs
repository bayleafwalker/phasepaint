import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {station} from './materials.mjs'
import {nightTrain} from './night-train.mjs'
import {lastReach} from './last-reach.mjs'
import {living} from './composition.mjs'
import {example} from './painting.mjs'
import {render} from '../../experiments/living/render.mjs'
import {openTimeline} from '../../experiments/living/lifeblood/program.mjs'
import {compareWitness, verifyPlayback} from './parity.mjs'

const scene = station()
const aava=living(nightTrain())
const aavaVectors=Array.from({length:48},(_,k)=>({train:[Math.floor(k/4),12],weather:[k%4,4]}))
const reach=living(lastReach())
const riverVectors=Array.from({length:96},(_,k)=>({current:[Math.floor(k/8),12],boat:[k%8,8]}))
const vectors = [
  {weather:[1,8], train:[4,8]},
  {weather:[1,8], train:[7,8]},
  {weather:[4294967294,4294967295], train:[4,8]},
]

test('hold independent clocks, including an occluded train, and check half-open events', async () => {
  const result = await verifyPlayback(scene, vectors)
  assert.equal(result.ok, true)
  assert.deepEqual(result.witnesses.map(w => w.events), [['passing'], [], ['passing']])
  assert.deepEqual(result.witnesses.map(w => w.poses[result.layers.indexOf('headlamp')]), [4,7,4])
  assert.deepEqual(result.witnesses.map(w => w.poses[result.layers.indexOf('flake-0')]), [1,1,7])
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
  const harbour = await verifyPlayback(example(), [{watch:[5,8],tide:[1,8]}])
  assert.equal(harbour.ok, true)
  assert.equal(harbour.witnesses[0].poses[harbour.layers.indexOf('lamp')], 1)
})

test('diagnose damaged RGBA, hidden poses and event membership independently', async () => {
  const phases = vectors[1]
  const rgba = render(scene, phases)
  const {witnesses:[{poses, events}]} = await verifyPlayback(scene, [phases])
  rgba[7] ^= 1
  poses[scene.layers.findIndex(l => l.id === 'headlamp')] = 0
  events.push('passing')
  const report = compareWitness(scene, phases, {rgba, poses, events})
  assert.equal(report.ok, false)
  assert.deepEqual(report.mismatch.pixel, {x:1,y:0,channel:'A',expected:255,actual:254})
  assert.deepEqual(report.mismatch.expectedEvents, [])
  assert.equal(report.mismatch.expectedPoses[scene.layers.findIndex(l => l.id === 'headlamp')], 7)
})

test('the public verifier fails when the Wasm slot reader is wrong', async t => {
  const instantiate = WebAssembly.instantiate
  t.mock.method(WebAssembly, 'instantiate', async (...args) => {
    const {instance} = await instantiate(...args)
    return {instance:{exports:{...instance.exports, slot:() => 0}}}
  })
  const result = await verifyPlayback(scene, [vectors[0]])
  assert.equal(result.ok, false)
  assert.equal(result.witnesses[0].mismatch.expectedPoses[result.layers.indexOf('headlamp')], 4)
})

test('refuse missing, out-of-range and oversized witnesses', async () => {
  for (const bad of [[], Array(17).fill(vectors[0]), [{}], [{...vectors[0],x:[0,1]}],
    ...[[0,0],[1,1],[0.2,1],[0,2**32],[-1,2],[0n,1n]].map(train => [{...vectors[0],train}])])
    await assert.rejects(verifyPlayback(scene, bad), /phase/)
  await assert.rejects(verifyPlayback({...scene,width:1720,height:720}, vectors), /budget/)
})

test('bounded cropped motion can use the Wasm reader while scalar checks stay within their own budget', async () => {
  const layer={kind:'pose',id:'boat',clock:'wind',rect:[0,1,2,1],color:'#ab9067',coverage:'/wA=',
    path:Array.from({length:160},(_,i)=>[i,0])}
  const s={version:2,id:'riverside',width:224,height:126,clocks:[{id:'wind'}],layers:[layer],events:[]}
  const result=await verifyPlayback(s,[{wind:[0,1]},{wind:[159,160]}])
  assert.ok(result.ok)
  assert.notEqual(result.witnesses[0].rgbaSha256,result.witnesses[1].rgbaSha256)
  s.width=1000
  s.height=600
  s.layers=Array.from({length:8},(_,i)=>({...layer,id:'boat-'+i}))
  await assert.rejects(verifyPlayback(s,Array(16).fill({wind:[0,1]})),/reference.*budget/i)
})

test('Chromium runs the same witnesses through the browser Wasm reader', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROME})
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/*', route => {
    const {origin, pathname} = new URL(route.request().url())
    if (origin !== 'https://studio.test') return route.abort()
    if (pathname === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    if (!/^\/(studio\/agent|experiments\/living)(\/[a-z-]+)+\.(mjs|wasm)$/.test(pathname))
      return route.abort()
    return route.fulfill({
      contentType:pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      body:readFileSync(new URL('../..'+pathname,import.meta.url))
    })
  })
  await page.goto('https://studio.test/')
  for (const [painting,turns] of [[scene,vectors],[aava,aavaVectors.slice(18,34)],[reach,riverVectors.slice(29,45)]]) {
    const result = await page.evaluate(async ({scene,vectors}) => {
      const {verifyPlayback} = await import('/studio/agent/parity.mjs')
      return verifyPlayback(scene,vectors)
    }, {scene:painting,vectors:turns})
    assert.equal(result.ok,true)
    assert.deepEqual(result,await verifyPlayback(painting,turns))
  }
})

for (const [painting,turns] of [[scene,vectors],[aava,aavaVectors],[reach,riverVectors]]) test(
  'independent native compiler, draw and event reader agree for '+painting.id,
  {skip:!process.env.PLAYER}, async t => {
    const folder = mkdtempSync(join(tmpdir(),'phasepaint-parity-'))
    t.after(() => rmSync(folder, {recursive:true,force:true}))
    const run = (args,input) => execFileSync(process.env.PLAYER,args,
      {input,env:{...process.env,PP_PACK_DIR:folder},timeout:10000})
    const scene=painting
    const pack = run(['--compile','144'],JSON.stringify(scene))
    writeFileSync(join(folder,'demo.qfp.gz'),pack)
    const wasm = readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
    const timeline = await openTimeline(wasm,gunzipSync(pack))
    for (const phases of turns) {
      const vector = scene.clocks.map(({id}) => phases[id])
      const args = ['demo',...vector.flat().map(String)]
      const rgba = run(['--draw-phases',...args])
      const events = run(['--events-phases',...args]).toString().trim().split('\n').filter(Boolean)
      const {poses} = timeline.evaluate(vector)
      const result = compareWitness(scene, phases, {rgba,poses,events})
      assert.equal(result.ok,true,JSON.stringify(result.mismatch))
    }
  })
