import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pack,unpack} from '../../experiments/living/bundle.mjs'
import {createHistory} from '../../experiments/living/edit.mjs'
import {glasswater,drivers} from '../../experiments/living/crossing/glasswater.mjs'
import {recover,openArchive} from './recover.mjs'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const scene=JSON.parse(JSON.stringify(glasswater())),source={scene,drivers}
const history=createHistory(scene)
const lamp=s=>s.layers.find(l=>l.id==='lamp')
history.apply('lamp',{color:'#123456'})
const base=await history.checkpoint()
history.apply('lamp',{color:'#222222'})
function brush(index){
  const layer=scene.layers.find(l=>l.id==='gate-0')
  const ink=Buffer.from(layer.coverage,'base64')
  ink[index]^=255
  history.apply(layer.id,{coverage:ink.toString('base64')})
}
brush(0)
const local=await history.checkpoint()
await history.recover(base)
history.apply('lamp',{color:lamp(scene).color})
brush(1)
const incoming=await history.checkpoint()
const data={version:1,source,base,local,incoming,choices:[]}

test('reopen with two strokes, an incoming reversion and multiple decisions',async()=>{
  const first=await recover(data)
  assert.equal(first.report.pending.length,2)
  assert.equal(lamp(first.earlier.scene).color,'#123456')
  assert.equal(lamp(first.current.scene).color,'#222222')
  await assert.rejects(recover(data,[['lamp','combine']]),/Choose a resolution/)
  const second=await recover(openArchive(first.archive),[['gate-0','combine']])
  assert.deepEqual(second.report.pending.map(r=>r.id),['lamp'])
  const ink=s=>Buffer.from(s.layers.find(l=>l.id==='gate-0').coverage,'base64')
  const expected=ink(scene)
  expected[0]^=255;expected[1]^=255
  assert.deepEqual(ink(second.current.scene),expected)
  const third=await recover(openArchive(second.archive),[['lamp','replace']])
  assert.deepEqual(third.report.pending,[])
  assert.equal(lamp(third.current.scene).color,lamp(scene).color)
  assert.deepEqual(third.report.inherited.find(r=>r.id==='lamp').fields,['color'])
  const restored=createHistory(scene)
  await restored.recover(third.checkpoint)
  restored.undo()
  assert.deepEqual(restored.unresolved,['lamp'])
  assert.deepEqual(restored.scene,second.current.scene)
  restored.redo()
  assert.deepEqual(restored.scene,third.current.scene)
  assert.deepEqual(await recover(openArchive(third.archive)),third)
})

test('reject corruption, wrong scene, duplicate choices and nested reviews',async()=>{
  const first=await recover(data)
  assert.throws(()=>openArchive(first.archive.replace('123456','123457')),/Damaged/)
  const wrong=structuredClone(data)
  lamp(wrong.source.scene).color='#432121'
  await assert.rejects(recover(wrong),/checkpoint|source/i)
  await assert.rejects(recover({...data,local:first.checkpoint}),/existing local/)
  await assert.rejects(recover(data,[['lamp','keep'],['lamp','replace']]),/already decided/)
})

test('recover offline inspector from archive alone',{skip:!process.env.PLAYER},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'edition-archive-'))
  try{
    const run=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('./recover.mjs',import.meta.url)),...args],{cwd:dir})
    for(const [name,text] of Object.entries({source:await pack(scene),base,local,incoming}))
      writeFileSync(join(dir,name),text)
    run('first','start','source','base','local','incoming')
    run('second','resume','first/archive.json','lamp','keep')
    const restored=createHistory(await unpack(readFileSync(join(dir,'second/original.json'))))
    await restored.recover(readFileSync(join(dir,'second/current.edits'),'utf8'))
    assert.deepEqual(restored.unresolved,['gate-0'])
    assert.match(readFileSync(join(dir,'second/compare.html'),'utf8'),/Earlier/)
    assert.equal(JSON.parse(readFileSync(join(dir,'second/review.json'))).pending.length,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
