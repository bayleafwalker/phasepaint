import {test} from 'node:test'
import assert from 'node:assert/strict'
import {audit} from './audit.mjs'
const digest='a'.repeat(64)
const header={chromium:'fixture',assets:{'coal.wasm':digest,'edition.pt':digest}}
const rows=Array.from({length:181},(_,minute)=>({
  minute,n:minute*3600,draws:minute*60+1,elapsed:minute*60000,
  hidden:0,digest,native:digest,maxGap:16,button:minute===180?'Replay':'Pause'
}))
const end={complete:true,draws:10801,checks:181}
test('only an uninterrupted full trace qualifies',()=>{
  assert(audit([header,...rows,end]).complete)
  assert(!audit([header,...rows.slice(0,4)],true).complete)
  assert.throws(()=>audit([header,...rows]))
  assert.throws(()=>audit([header,...rows.slice(0,10),end]))
  for(const change of [{hidden:1},{digest:'b'.repeat(64)},{n:1},{elapsed:1200},{draws:1},{minute:42}]){
    const altered=rows.with(25,{...rows[25],...change})
    assert.throws(()=>audit([header,...altered,end],true))
  }
})
