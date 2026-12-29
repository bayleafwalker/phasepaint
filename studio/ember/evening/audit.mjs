// A partial trace is useful progress but cannot satisfy the completion check.
import assert from 'node:assert/strict'
import {readFileSync as file} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export function audit(records,partial=false){
  const [header,...rows]=records
  assert(header.chromium&&header.assets['coal.wasm']&&header.assets['edition.pt'])
  const done=rows.at(-1)?.complete===true?rows.pop():null
  assert(rows.length>0&&rows.length<=181)
  let n=-1,draws=0,worst=0
  for(const [index,row] of rows.entries()){
    assert.equal(row.minute,index)
    assert.equal(row.hidden,0)
    assert.match(row.digest,/^[0-9a-f]{64}$/)
    assert.equal(row.digest,row.native)
    assert(Number.isInteger(row.n)&&row.n>n&&row.n<=648000)
    assert(row.draws>draws&&row.maxGap>=0)
    assert(Math.abs(row.n-Math.min(648000,row.elapsed*.06))<180)
    assert(Math.abs(row.elapsed-index*60000)<10000)
    assert.equal(row.button,row.n===648000?'Replay':'Pause')
    n=row.n
    draws=row.draws
    worst=Math.max(worst,row.maxGap)
  }
  if(done||!partial){
    assert(done,'No completed playback record')
    assert.equal(rows.length,181)
    assert.equal(done.checks,181)
    assert.equal(done.draws,draws)
    assert.equal(n,648000)
    assert(rows.at(-1).elapsed>=10800000)
  }
  return {complete:!!done,checks:rows.length,lastSample:n,draws,maxObservedGapMs:worst}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [out,mode]=process.argv.slice(2)
  const rows=file(join(out,'soak.ndjson'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
  for(const [name,expected] of Object.entries(rows[0].assets)){
    assert(/^(media\/)?[a-z0-9][a-z0-9.-]*$/.test(name))
    assert.equal(createHash('sha256').update(file(join(out,'site',name))).digest('hex'),expected)
  }
  console.log(audit(rows,mode==='--partial'))
}
