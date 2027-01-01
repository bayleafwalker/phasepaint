// Recheck a retained report independently of the run and its console output.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {edition,order,verify} from './trial.mjs'

const total=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
const maximum=(rows,key)=>Math.max(...rows.map(r=>r[key]))

export function summary(report,publication){
  const {windows,continuous,display,sha256}=report
  assert(report.complete===true&&report.smoke===false,'Expected a complete long trial')
  assert(!report.rejected,'Trial contains a rejected observation')
  assert.equal(typeof display,'boolean')
  const diagnostic=report.diagnosticTimerMs!==undefined
  if(diagnostic)assert(!display&&report.diagnosticTimerMs===100,'Unexpected timer diagnostic')
  assert.deepEqual(sha256,publication.hashes,'Different publication')
  if(display)assert(report.meter?.method,'Missing meter')
  else assert(!report.meter&&!report.device,'Headless run has physical metadata')
  for(const path of report.requested){
    assert(publication.data.has(path),'Request outside publication')
  }
  for(const path of publication.required)assert(report.requested.includes(path),'Missing media '+path)
  const route=order(false).flatMap(([mode,ms,n=1])=>Array.from({length:n},()=>[mode,ms]))
  assert.deepEqual(windows.map(r=>[r.mode,r.duration]),route,'Missing or reordered window')
  const refresh=new Set()
  for(const row of windows){
    verify(row,display)
    if(diagnostic){
      const {startMs,endMs,overlapMs,timerMaxMs,callbacks}=row.timer??{}
      assert([startMs,endMs,overlapMs,timerMaxMs,row.writeMaxMs].every(Number.isFinite)&&
        Number.isSafeInteger(callbacks)&&callbacks>0&&startMs>=0&&endMs<=row.elapsedMs&&
        Math.abs(endMs-startMs-row.writeMaxMs)<=.002&&timerMaxMs>0&&timerMaxMs<=row.elapsedMs&&
        overlapMs>0&&overlapMs<=Math.min(timerMaxMs,row.writeMaxMs),'Invalid timer overlap')
    }else assert(!('timer' in row),'Unlabelled timer diagnostic')
    assert(row.processes>0&&row.browserCpuMs>=0&&row.churn>=0,'Missing CPU information')
    if(row.mode!=='still')assert(row.browserCpuMs>0,'Missing active CPU delta')
    assert(row.memory.nodes>0&&row.memory.jsEventListeners>0&&row.memory.usedSize>0,'Missing memory information')
    if(display){
      const energy=row.estimatedJoules??row.joules
      const watts=row.estimatedWatts??row.watts
      // The report rounds times, energy and power separately to three decimals.
      assert(energy>0&&watts>0&&Math.abs(energy-watts*row.ms/1000)<.001+(row.ms+watts)/1e6,
        'Inconsistent energy')
      if('estimatedJoules' in row)assert(row.intervals>0&&row.maxSampleGapMs>0&&row.maxSampleGapMs<=500,
        'Missing sensor samples')
      if(row.mode!=='still')assert(row.refreshNs.length===1&&row.refreshNs[0]>0,'Missing refresh period')
      for(const ns of row.refreshNs)refresh.add(ns)
    }
  }
  if(display)assert.equal(refresh.size,1,'Display refresh period changed')
  const held=windows.filter(r=>r.mode==='post')
  assert(continuous.elapsedMs>=600000&&continuous.elapsedMs>=total(held,'elapsedMs')-1,'Incomplete hold')
  assert(continuous.writes>=total(held,'writes')&&continuous.maxGapMs>0&&continuous.maxGapMs<=2000,'Gap in hold')
  const rows=[]
  for(const mode of ['still','sailing','moored','post']){
    const group=windows.filter(r=>r.mode===mode)
    const seconds=total(group,'elapsedMs')/1000
    const row={mode,seconds,writes:total(group,'writes'),changes:total(group,'updates'),
      cpuMs:total(group,'browserCpuMs'),longestWriteGapMs:mode==='still'?null:maximum(group,'writeMaxMs')}
    if(diagnostic)row.timerOverlapMs=group.reduce((a,b)=>a.writeMaxMs>=b.writeMaxMs?a:b).timer.overlapMs
    if(display){
      row.presentations=total(group,'presentations')
      row.boardJoules=group.reduce((n,r)=>n+(r.estimatedJoules??r.joules),0)
      row.boardWatts=row.boardJoules*1000/total(group,'ms')
    }
    rows.push(row)
  }
  return rows
}

if(import.meta.main){
  const [, ,directory,path]=process.argv
  const report=JSON.parse(readFileSync(path))
  const rows=summary(report,edition(directory))
  for(const row of rows)for(const [field,value] of Object.entries(row)){
    if(typeof value==='number')row[field]=Number(value.toFixed(3))
  }
  console.table(rows)
}
