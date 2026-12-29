import test from 'node:test'
import assert from 'node:assert/strict'
import {dusk} from './dusk.mjs'
import {bindPins,readPins,revisePins} from './pin-review.mjs'
import {frames,project} from './model.mjs'

test('reports bind both projects and only repair declared poses and linked copies',async()=>{
  const doc=dusk(),layer=doc.scene.layers.find(l=>l.id==='willow')
  const methods=['hold','interpolate','hermite','harmonic','linearGraph','compact','graph']
  const inspect=[5,6].map(pose=>{
    const point=frames(layer,pose-1).get('lamp').anchor
    const proposals=Object.fromEntries(methods.map(name=>[name,point]))
    proposals.hold=[point[0]+pose,point[1]]
    return {pose,spread:pose,proposals}
  })
  const info={layer:'willow',joint:'lamp',filled:[4,5],method:'interpolate',inspect}
  const result=revisePins(doc,info,[[5,'interpolate']])
  const make=(data={})=>bindPins(doc,result,'willow','lamp',{...info,...data})
  const report=await make()
  const read=await readPins(doc,report)
  assert.equal(read.inspect[0].pose,6)
  assert.deepEqual(await readPins(result,report),read)
  assert.deepEqual(project(result),result)
  assert.deepEqual(doc,dusk())
  assert.throws(()=>revisePins(doc,info,[[7,'hold']]),/Unknown repair/)
  await assert.rejects(readPins(doc,await make({filled:[4,4]})),/indices/)
  await assert.rejects(readPins(doc,await make({inspect:[inspect[0],inspect[0]]})),/proposal/)
  const invalid=structuredClone(inspect)
  invalid[0].spread=1
  await assert.rejects(readPins(doc,await make({inspect:invalid})),/proposal/)
  await assert.rejects(readPins(doc,{...report,method:'hold'}),/Damaged/)
  await assert.rejects(readPins(result,await make({method:'hold'})),/disagrees/)
  const altered=dusk()
  altered.scene.layers[0].color='#010203'
  await assert.rejects(readPins(altered,await make()),/matching/)
})
