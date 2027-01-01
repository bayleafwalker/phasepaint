// Run with a fresh build of the C recorder. This check is intentionally
// independent of the exact interleaving and sampling of the saved traces.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {replay} from './replay.mjs'

const [, ,binary,repeat='1']=process.argv
if(!binary||!/^(?:[1-9]|10)$/.test(repeat))throw Error('Use node live.mjs ./counter [1-10]')
const run=mode=>spawnSync(binary,[mode],{timeout:20_000,encoding:'utf8'})
assert.equal(run('unknown').status,2)
for(let i=1;i<=+repeat;i++){
  for(const mode of ['early','late','priority']){
    const {stdout,stderr,error,status}=run(mode)
    if(error)throw error
    assert.equal(status,0,stderr)
    const priority=mode==='priority'
    const {claims,events,samples}=replay(stdout,{priority})
    assert.equal(claims,mode==='late'?19:18)
    assert.deepEqual(samples.at(-1),[18,0,0,0,17,1,0,0])
    if(priority)assert.throws(()=>replay(stdout),/Record 21 .*expected B1, saw B8/)
    console.log(i,mode,claims,'claims',events.at(-1).ns,'ns')
  }
}
