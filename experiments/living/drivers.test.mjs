import test from 'node:test'
import assert from 'node:assert/strict'
import {checkDrivers,chooseDrivers,driversFor,hasOwnSpeeds,readFraction} from './drivers.mjs'

const scene={version:2,id:'north-mole',clocks:[{id:'turn'},{id:'swell'}]}
test('fractions stay exact and odd text is refused',()=>{
  for(const [text,want] of [['8',[8,1]],[' 1.25 ',[5,4]],['.5',[1,2]],['4/6',[2,3]],['0',[0,1]],['0.1',[1,10]]])
    assert.deepEqual(readFraction(text),want,text)
  for(const text of ['','-1','1e3','1/0','8s','1.2.3','.','1/2/3','Infinity'])assert.throws(()=>readFraction(text),/Use a number/,text)
})
test('chosen speeds replace the defaults only for their painting',()=>{
  const original=driversFor(scene),other={version:2,id:'other',clocks:[{id:'turn'}]}
  const next=[{id:'swell',seconds:[2,1],offset:[0,1]},{id:'turn',seconds:[9,1],offset:[1,2]}]
  chooseDrivers(scene,next)
  assert.deepEqual(driversFor(scene),[next[1],next[0]])
  assert.ok(hasOwnSpeeds(scene))
  assert.ok(!hasOwnSpeeds(other)&&!hasOwnSpeeds({...scene,clocks:[{id:'tide'},{id:'swell'}]}))
  driversFor(scene)[0].seconds[0]=1
  assert.equal(driversFor(scene)[0].seconds[0],9)
  chooseDrivers(scene,original)
  assert.ok(!hasOwnSpeeds(scene))
  for(const bad of [[],[next[0]],[next[0],next[0]],[{...next[0],seconds:[0,1]},next[1]],[{...next[0],offset:[1,1]},next[1]],[{...next[0],seconds:[1.5,1]},next[1]]])
    assert.throws(()=>checkDrivers(scene,bad))
})
