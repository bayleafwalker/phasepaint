import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {bindPins,methods,revisePins} from '../living/rig/pin-review.mjs'
import {learn} from '../living/rig/choices.mjs'
import {compareGaps,matchedGaps,stage} from './selective.mjs'
import {trial} from './choice-fixtures.mjs'
import {invoke,predict} from './local-predict.mjs'

const truth=[2,3,4,3,2,1,0,1].map(x=>[x,0])
const observed=truth.map((p,i)=>i===0||i===7?null:p)
const candidates=Object.fromEntries(methods.map(m=>[m,truth.map((p,i)=>observed[i]??(m==='hold'?[0,0]:p))]))
const mock={candidates,recommended:'hold',heldOutRMS:{hold:1,interpolate:1}}
const rank=()=>({order:['interpolate']})

test('cross-seam suggestion follows parent, ignores hidden offsets and requires validation support',async()=>{
  for(const root of [false,true]){
    const {report,doc}=await trial({id:9,observed,truth,root},mock,false)
    const gaps=compareGaps(doc,report,rank)
    assert.equal(gaps.length,1)
    assert.deepEqual(gaps[0].poses,[8,1])
    assert.equal(gaps[0].reason,'transfer')
    assert.deepEqual(stage(doc,report,gaps).scene.layers[1].joints.at(-1).path.map(([x,y])=>[x||0,y||0]),truth)
    assert.equal(compareGaps(doc,{...report,heldOutRMS:{}},rank)[0].reason,'no local validation')
    assert.equal(compareGaps(doc,{...report,heldOutRMS:{hold:1,interpolate:99}},rank)[0].reason,'validation margin')
    assert.throws(()=>compareGaps(doc,report,rank,{motion:false,disagreement:false}),/feature/)
  }
})

test('nearest windows abstain without support, refuse hidden points and protect against a losing window',()=>{
  const gap={poses:[8,1],imported:['interpolate','interpolate']}
  const window=(index,lose=false)=>{
    const indices=[index,index+1]
    return {indices,pins:Object.fromEntries(methods.map(m=>[m,indices.map(i=>
      (m==='hold')!==lose?[0,0]:truth[i])]))}
  }
  const choose=(windows,path=observed)=>matchedGaps(path,candidates,windows,[gap],'hold')[0].selected
  assert.deepEqual(choose([window(2),window(3),window(4)]),gap.imported)
  assert.deepEqual(choose([window(2)]),['hold','hold'])
  assert.deepEqual(choose([window(2),window(3),window(4,true)]),['hold','hold'])
  assert.throws(()=>choose([window(0)]),/hidden/)
  assert.throws(()=>choose([],truth),/hidden/)
})

test('local matched comparison consumes bound reports and unrelated choices',{skip:!process.env.PY},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'pin-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const donor=await trial({id:11,observed,truth,root:false},mock,true)
  const target={id:13,observed,truth,root:false}
  const {doc,report}=await trial(target,predict([target])[0],false)
  const repaired=revisePins(doc,report,report.inspect.map(r=>[r.pose,report.method]))
  const bound=await bindPins(doc,repaired,'arm','vane',report)
  const save=(name,obj)=>{
    const path=join(dir,name)
    writeFileSync(path,JSON.stringify(obj))
    return path
  }
  const out=join(dir,'compare')
  invoke(process.execPath,[fileURLToPath(new URL('./selective.mjs',import.meta.url)),'--matched',
    save('rig',repaired),save('review',bound),out,save('choices',donor.file)],{input:''})
  assert.equal(JSON.parse(readFileSync(join(out,'comparison.json'))).matched,true)
  const path=JSON.parse(readFileSync(join(out,'suggestion.rig.json'))).scene.layers[1].joints.at(-1).path
  for(const [i,p] of observed.entries())if(p)assert.deepEqual(path[i].slice(0,2),p)
  await assert.rejects(learn(repaired,report,[donor.file,donor.file]),/distinct/)
  await assert.rejects(learn(repaired,report,[{...donor.file,checksum:'0'.repeat(64)}]),/Damaged/)
})
