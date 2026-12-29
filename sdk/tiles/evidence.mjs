import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

// Recheck the exported evidence without relying on what the page announced.
export function audit(report){
  assert.equal(report.version,'PT01-reading/1')
  const {network,passes,trace,coldCount}=report
  assert.equal(network.length,coldCount,'Late network request')
  assert(network.every(r=>r.finished&&!r.blocked&&Number.isSafeInteger(r.bytes)&&r.bytes>0),'Incomplete network evidence')
  assert.equal(passes.length,4)
  assert.equal(trace.filter(e=>e.kind==='visibility'&&e.hidden).length,2,'Unexpected tab transitions')
  assert.equal(trace.filter(e=>e.kind==='visibility'&&!e.hidden).length,2,'Missing return')
  assert(!trace.some(e=>e.kind==='write'&&(e.hidden||!Number.isInteger(e.sample)||
    e.sample<0||e.sample>=3600||e.sample%2)),'Hidden or invalid write')
  const assets={}
  for(const slug of ['after-the-rain','the-cobalt-hour']){
    const files=network.filter(r=>r.path.startsWith(slug+'/reading/'))
    const expected=Array.from({length:9},(_,i)=>slug+'/reading/'+i+'.lfd')
    if(slug==='after-the-rain')expected.push(slug+'/reading/ground.png')
    assert.deepEqual(files.map(e=>e.path).sort(),expected.sort())
    assets[slug]=files.reduce((n,r)=>n+r.bytes,0)
    const events=trace.filter(e=>e.slug===slug)
    const count=k=>events.filter(e=>e.kind===k).length
    assert.equal(count('manual-pause'),1)
    assert.equal(count('out-of-view'),2)
    if(report.reduce||report.saveData)assert.equal(count('preference'),1)
    const resume=events.find(e=>e.kind==='resume-check')
    assert(resume?.hiddenMs>=3000&&resume.resumeMs>=0,'Incomplete suspension evidence')
    for(const kind of ['cold','warm']){
      const pass=passes.find(p=>p.kind===kind&&p.slug===slug)
      const rows=events.filter(e=>e.kind==='write'&&e.stage===kind+'-'+slug)
      // Cold passes also contain writes around the manual pause.
      assert(pass?.count>=2&&rows.length>=pass.count,'Missing motion')
      assert.equal(rows[0].ms-pass.begin,pass.firstWriteMs)
      assert.equal(rows[1].ms-pass.begin,pass.firstMotionMs)
      const hold=events.filter(e=>e.stage===kind+'-'+slug&&e.kind.startsWith('hold-'))
      assert.equal(hold.length,2)
      assert(hold[1].ms-hold[0].ms>=report.holdMs-5,'Short hold')
      assert(rows.some(r=>r.ms>=hold[0].ms&&r.ms<hold[1].ms),'Stalled hold')
    }
  }
  return {assets,coldRequests:coldCount,coldBytes:network.reduce((n,r)=>n+r.bytes,0),returnRequests:0}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(audit(JSON.parse(readFileSync(process.argv[2]))))
