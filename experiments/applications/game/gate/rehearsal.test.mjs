import test from 'node:test'
import assert from 'node:assert/strict'
import {rehearse} from './rehearsal.mjs'
import {editions} from './editions.mjs'

test('all 2,304 gate rehearsals keep incompatible choices local and retired lights dark',()=>{
  const trusted=structuredClone(editions)
  for(const a of editions)for(const b of editions)
    for(let bits=0;bits<4;bits++)for(let here=0;here<4;here++)
      for(let take=0;take<4;take++)for(let retired=0;retired<4;retired++){
        const {before,after,rows}=rehearse(a.digest,bits,b.digest,here,take,retired,['Pilgrim',''])
        const available=(a.id==='warning')!==(b.id==='warning')?1:3
        assert.equal(before,here&~retired)
        assert.equal(after,((bits&take&available)|(here&~(take&available)))&~retired)
        assert.equal(rows[0].name,'Pilgrim')
        assert.equal(rows[1].name,b.lamps[1].name)
      }
  assert.deepEqual(editions,trusted)
})
test('unreviewed profiles and malformed edits fail',()=>{
  const args=[editions[0].digest,3,editions[1].digest,0,3,0,['','']]
  for(const [i,v] of [[0,'fake'],[1,-1],[2,undefined],[3,4],[4,1.2],[5,4],[6,['a']],[6,['x'.repeat(41),'']]])
    assert.throws(()=>rehearse(...args.with(i,v)))
})
