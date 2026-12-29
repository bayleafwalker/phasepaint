import test from 'node:test'
import assert from 'node:assert/strict'
import {bookmark,migrate,restore,fragment,parseFragment} from './index.mjs'
import {waymarks,coal,billets,readWaymarks,writeWaymarks,trailRequest,hearthRequest} from './editions.mjs'

const original=readWaymarks('#v1.28c747d7.3599,1,617,6')
const {'lamp-ii':lamp,rain,...other}=waymarks.fields
const changed={...waymarks,edition:'test-split',clocks:waymarks.clocks.toReversed(),
  fields:{...other,flame:lamp,spill:lamp,fog:rain}}
const plan={painting:waymarks.painting,from:waymarks.edition,to:changed.edition,
  route:{'lamp-ii':['spill','flame']},retire:{rain:'Replaced by hand-painted weather'},add:{fog:0}}
const run=(p=plan,s=changed,b=original)=>migrate(waymarks,s,b,p)

test('Waymarks lamp bits, held zero and automatic walking remain distinct',()=>{
  assert.deepEqual(trailRequest(original),{request:{sample:3599,hidden:['shower','drops'],
    phases:{walk:[617,3600]}},lit:[false,true,true,false]})
  for(let i=0;i<16;i++)for(let r=0;r<=3;r++)for(const hold of ['-',0,3599]){
    const raw='#0,'+r+','+hold+','+i
    const saved=readWaymarks(raw)
    assert.equal(writeWaymarks(saved),'#v1.28c747d7.'+raw.slice(1))
    assert.equal(trailRequest(saved).request.phases?.walk[0],hold==='-'?undefined:hold)
    assert.equal(saved.controls['lamp-iv'],i&1)
    assert.equal(saved.controls['lamp-i'],i>>3)
  }
  for(const bad of ['#v1.28c747d8.0,0,-,0','#3600,1,-,3','#1,4,-,3','#1,2,3600,0','#1,2,-,16'])
    assert.throws(()=>readWaymarks(bad),RangeError)
})

test('reorder, lamp split and retirement are deterministic and auditable',()=>{
  const {saved,changes,clockSources}=run()
  assert.deepEqual(clockSources.map(i=>waymarks.clocks[i]),changed.clocks)
  assert.equal(saved.controls.walk,617)
  assert.equal(saved.sample,3599)
  assert.deepEqual(changes,[
    {kind:'split',key:'lamp-ii',to:['flame','spill'],value:1},
    {kind:'retire',key:'rain',value:1,reason:plan.retire.rain},
    {kind:'add',key:'fog',value:0}])
  assert.equal(saved.controls.flame,1)
  assert.equal(saved.controls.spill,1)
  const shuffled=Object.fromEntries(Object.entries(original.controls).reverse())
  assert.equal(JSON.stringify(run()),JSON.stringify(run({...plan,route:{'lamp-ii':['flame','spill']}},
    changed,{...original,controls:shuffled})))
  assert.deepEqual(restore(changed,JSON.parse(JSON.stringify(saved))),saved)
  assert.throws(()=>writeWaymarks(saved),/edition/)
})

test('no dropped fields, implicit conversions, stale paths or ambiguous writes',()=>{
  const before=JSON.stringify(original)
  for(const update of [{from:'wrong'},{to:'wrong'},{painting:coal.painting},{unknown:true},
    {route:{}},{route:{'lamp-ii':[]}},{route:{'lamp-ii':['spill','spill']}},
    {route:{'lamp-ii':['spill','lamp-i']}},{retire:{}},{retire:{rain:' '}},
    {retire:{...plan.retire,'lamp-ii':'Moved'}},{add:{}},{add:{fog:4}},{add:{fog:1,walk:null}},
    {add:{fog:1,extra:0}},{route:{...plan.route,missing:['walk']}}])
    assert.throws(()=>run({...plan,...update}),RangeError)
  for(const update of [{clocks:['walk','walk']},{clocks:changed.clocks.with(0,'new')},
    {hz:30},{end:3600},{fields:{...changed.fields,flame:rain}},{painting:coal.painting}])
    assert.throws(()=>run(plan,{...changed,...update}),RangeError)
  for(const update of [{version:2},{edition:coal.edition},{sample:3600},
    {controls:{...original.controls,walk:undefined}},{controls:{...original.controls,extra:0}},
    {controls:{...original.controls,walk:0.5}},{controls:{...original.controls,['__proto__']:0}}])
    assert.throws(()=>run(plan,changed,{...original,...update}),RangeError)
  assert.equal(JSON.stringify(original),before)
})

test('Last Coal per-log lighting needs nine explicit starting values',()=>{
  const controls={age:4350,drop:25,ember:90,glow:54,sparks:0}
  const fire=bookmark(coal,345678,controls)
  const add=Object.fromEntries(Object.keys(billets.fields).filter(k=>!(k in controls)).map(k=>[k,100]))
  const path={painting:coal.painting,from:coal.edition,to:billets.edition,route:{},retire:{},add}
  assert.throws(()=>migrate(coal,billets,fire,{...path,add:{}}),/Missing initial/)
  const {saved,changes}=migrate(coal,billets,fire,path)
  assert.equal(changes.length,9)
  const full={drop:100,ember:100,glow:100}
  assert.deepEqual(hearthRequest(saved),{sample:345678,controls:{...controls,logs:[full,full,full]}})
  const back={painting:coal.painting,from:billets.edition,to:coal.edition,route:{},retire:{},add:{}}
  assert.throws(()=>migrate(billets,coal,saved,back),/Unknown target/)
  back.retire=Object.fromEntries(Object.keys(add).map(k=>[k,'Use master only']))
  assert.deepEqual(migrate(billets,coal,saved,back).saved,fire)
  assert.throws(()=>bookmark(coal,648001,controls),RangeError)
  assert.throws(()=>bookmark(coal,0,{...controls,age:10801}),RangeError)
})

test('named URL fragments bind the edition and reject duplicate controls',()=>{
  const text=fragment(waymarks,original)
  assert.deepEqual(parseFragment(waymarks,new URL(text,'https://example.org').hash),original)
  assert.throws(()=>parseFragment(changed,text),/edition/)
  assert.throws(()=>parseFragment(waymarks,text.replace('%22rain%22','%22rain%22%3A0%2C%22rain%22')),/Noncanonical/)
  for(const bad of ['#named1.%','#named1.[]','#named1.'+'0'.repeat(16384)])
    assert.throws(()=>parseFragment(waymarks,bad),RangeError)
  const {saved}=run()
  assert.deepEqual(parseFragment(changed,fragment(changed,saved)),saved)
})

import {readWeather,writeWeather,separate,weather} from './revisions.mjs'
test('weather masks keep all compact presets and new independent layers',()=>{
  for(const edition of ['28c747d7','aabbccdd']){
    for(let i=0;i<8;i++)for(let lamps=0;lamps<16;lamps++){
      const saved=readWeather('#v2.'+edition+'.3599,'+i+',617,'+lamps,edition)
      const preset=[0,1,3,7].indexOf(i)
      const link=writeWeather(saved,edition)
      assert.equal(link,(preset<0?'#v2.':'#v1.')+edition+'.3599,'+(preset<0?i:preset)+',617,'+lamps)
      assert.deepEqual(readWeather(link,edition),saved)
      if(edition==='28c747d7')assert.deepEqual(readWeather(fragment(weather,saved)),saved)
      else assert.throws(()=>readWeather(link))
    }
  }
  assert.deepEqual(readWeather(fragment(waymarks,original)),separate(original))
  for(const link of ['#v2.28c747d7.0,8,-,0','#v2.28c747d7.0,0,3600,1','#v1.28c747d7.0,4,-,15'])
    assert.throws(()=>readWeather(link))
  assert.throws(()=>readWeather('#0,0,-,15','aabbccdd'))
})
