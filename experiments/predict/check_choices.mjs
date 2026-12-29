import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import {learn} from '../living/rig/choices.mjs'
import {revisePins,bindPins,readPins} from '../living/rig/pin-review.mjs'
import {predict,trials,trial,verify} from './choice-fixtures.mjs'

const proposals=predict(trials)
const evaluated=await Promise.all(trials.map((t,i)=>trial(t,proposals[i],true)))
const totals={pins:0,better:0,worse:0,original:0,reranked:0,ties:0,tieBetter:0,tieWorse:0,native:0}
for(const [i,t] of trials.entries()){
  const {doc,report,error}=evaluated[i]
  const files=evaluated.filter((_,k)=>trials[k].id!==t.id&&trials[k].root===t.root&&
    trials[k].observed.filter(p=>!p).length===report.filled.length).map(x=>x.file).filter(Boolean)
  const rank=files.length?await learn(doc,report,files):null
  const staged=new Map()
  for(const row of report.inspect){
    const scores=rank?.(row)
    const method=scores?.order[0]??report.method
    const before=error(row,report.method),after=error(row,method)
    const tied=error(row,scores?.tie??report.method)
    totals.ties+=tied
    totals.tieBetter+=Number(tied<before)
    totals.tieWorse+=Number(tied>before)
    totals.pins++
    totals.original+=before;totals.reranked+=after
    totals.better+=Number(after<before);totals.worse+=Number(after>before)
    staged.set(row.pose,method)
  }
  totals.native+=verify(revisePins(doc,report,staged))
}
assert.equal(totals.pins,56)
console.log({...totals,baselineRMS:Math.sqrt(totals.original/totals.pins),
  rerankedRMS:Math.sqrt(totals.reranked/totals.pins),tieRMS:Math.sqrt(totals.ties/totals.pins)})


// Optional local examples contain no saved choices. Select the first pair of
// different root rigs with disagreement across the four-pose gap.
if(process.argv[2]){
  const folder=process.argv[2]
  const demos=evaluated.filter((run,i)=>trials[i].root&&run.report.filled.length===4&&run.file).slice(0,2)
  assert.equal(demos.length,2)
  mkdirSync(folder)
  for(const [i,{doc,report}] of demos.entries()){
    const updated=revisePins(doc,report,report.inspect.map(row=>[row.pose,report.method]))
    const bound=await bindPins(doc,updated,'arm','vane',report)
    await readPins(doc,bound)
    const name=join(folder,'study-'+(i+1))
    writeFileSync(name+'.rig.json',JSON.stringify(doc),{flag:'wx'})
    writeFileSync(name+'.review.json',JSON.stringify(bound),{flag:'wx'})
    console.log(name,report.method,report.inspect.map(row=>[row.pose,row.spread]))
  }
}
