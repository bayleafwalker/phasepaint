import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {answer, grade, tasks} from './study/oracle.mjs'
export {grade}
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const arms=['docs','skills','sdk','visual']

// Each row describes one fresh session. The evaluator supplies outcomes, never
// the authoring model. Missing human judgments are excluded from denominators.
export function summarize(rows) {
  if(!Array.isArray(rows)||!rows.length) throw Error('Expected trial rows')
  const groups=new Map(), seen=new Set(), tasks=new Set()
  const budget=rows[0].budget
  const metrics=['unintended','preferred','resumed','understood','editable']
  for(const row of rows) {
    const {model,arm,task,attempts,seconds,usd,accepted}=row
    if(!Number.isSafeInteger(budget)||budget<1||row.budget!==budget||
      !Number.isSafeInteger(attempts)||attempts<1||attempts>budget||
      typeof accepted!=='boolean'||(!accepted&&attempts!==budget))
      throw Error('Inconsistent attempt budget or incomplete trial')
    if(!arms.includes(arm)||[model,task].some(s=>typeof s!=='string'||!s.trim())||
      [seconds,usd].some(v=>!Number.isFinite(v)||v<0)||
      metrics.some(k=>row[k]!=null&&typeof row[k]!=='boolean')) throw Error('Invalid trial')
    const key=JSON.stringify([model,arm]),id=JSON.stringify([model,arm,task])
    if(seen.has(id)) throw Error('Duplicate trial')
    seen.add(id)
    tasks.add(task)
    if(!groups.has(key)) groups.set(key,[])
    groups.get(key).push(row)
  }
  const summaries=[]
  for(const trials of groups.values()) {
    const [{model,arm}]=trials
    if(trials.length!==tasks.size||arms.some(a=>!groups.has(JSON.stringify([model,a]))))
      throw Error('Unmatched tasks or missing arm')
    const sum=f=>trials.reduce((n,r)=>n+f(r),0)
    const accepted=sum(r=>Number(r.accepted))
    const result={model,arm,budget,tasks:tasks.size,first:sum(r=>Number(r.accepted&&r.attempts===1)),
      accepted,corrections:sum(r=>r.attempts-1),seconds:sum(r=>r.seconds),usd:sum(r=>r.usd)}
    result.usdPerSuccess=accepted?result.usd/accepted:null
    result.secondsPerSuccess=accepted?result.seconds/accepted:null
    for(const k of metrics) result[k]={yes:sum(r=>Number(r[k]===true)),measured:sum(r=>Number(r[k]!=null))}
    summaries.push(result)
  }
  return summaries
}


const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex')
function exact(record, fields) {
  if(!record || typeof record!=='object' || !same(Object.keys(record).sort(),fields.split(' ').sort()))
    throw Error('Unexpected or missing trial fields')
}

// A runner gets the routing table. An author gets one sheet and its assigned resources.
export function plan(config) {
  exact(config,'models seed budget secondsPerAttempt')
  const {models,seed,budget,secondsPerAttempt}=config
  if(!Array.isArray(models)||!models.length||models.length>32||
      models.some(m=>typeof m!=='string'||!m.trim())||new Set(models).size!==models.length||
      typeof seed!=='string'||!seed.trim()||!Number.isSafeInteger(budget)||budget<1||budget>16||
      !Number.isSafeInteger(secondsPerAttempt)||secondsPerAttempt<1||secondsPerAttempt>86400)
    throw Error('Invalid study models, seed or budget')
  const trials=[]
  for(const model of models) for(const arm of arms) for(const [task,{brief,kind,source}] of Object.entries(tasks)) {
    const id=hash(['studio-study/1',seed,models,budget,secondsPerAttempt,model,arm,task,source,brief])
    trials.push({model,arm,task,sheet:{id,brief,kind,source:structuredClone(source),budget,secondsPerAttempt}})
  }
  return trials.sort((a,b)=>a.sheet.id.localeCompare(b.sheet.id))
}

export function checkSheet(config,sheet) {
  const match=plan(config).find(t=>t.sheet.id===sheet?.id)
  if(!match||!same(match.sheet,sheet)) throw Error('Unknown, modified or leaking author sheet')
  return true
}

function paired(rows,models) {
  const [reference,...others]=models
  return others.map(model=>{
    const tasks=[...new Set(rows.map(r=>r.task))]
    function measure(first) {
      function rate(name,arm,task) {
        const row=rows.find(r=>r.model===name&&r.arm===arm&&r.task===task)
        return Number(row.accepted&&(!first||row.attempts===1))
      }
      const pairs=tasks.map(task=>{
        const gap=arm=>rate(reference,arm,task)-rate(model,arm,task)
        return {task,docs:gap('docs'),visual:gap('visual'),reduction:gap('docs')-gap('visual')}
      })
      const mean=key=>pairs.reduce((s,p)=>s+p[key],0)/pairs.length
      const reduction=mean('reduction')
      const spread=pairs.reduce((s,p)=>s+(p.reduction-reduction)**2,0)
      const standardError=pairs.length>1?Math.sqrt(spread/(pairs.length*(pairs.length-1))):null
      return {docs:mean('docs'),visual:mean('visual'),reduction,standardError,pairs}
    }
    return {reference,model,first:measure(true),eventual:measure(false)}
  })
}

// Runner observations carry costs and candidate sources only. Compute decisions here.
export function evaluate(config,attempts) {
  const trials=plan(config)
  if(!Array.isArray(attempts)||attempts.length>trials.length*config.budget) throw Error('Invalid attempt budget')
  const byId=new Map(trials.map(t=>[t.sheet.id,[]]))
  for(const record of attempts) {
    exact(record,'id attempt seconds usd source')
    const {id,attempt,seconds,usd}=record
    if(!byId.has(id)) throw Error('Unmatched trial or budget')
    const log=byId.get(id)
    if(attempt!==log.length+1||attempt>config.budget) throw Error('Unexpected attempt or budget')
    if(!Number.isFinite(seconds)||seconds<=0||!Number.isFinite(usd)||usd<0) throw Error('Invalid time or cost')
    log.push(record)
  }
  const rows=[], trace=[]
  for(const {model,arm,task,sheet} of trials) {
    const {id,budget,secondsPerAttempt}=sheet
    const log=byId.get(id)
    let decision, seconds=0, usd=0, unintended=null
    for(const entry of log) {
      if(decision?.accepted) throw Error('Extra attempt after success')
      seconds+=entry.seconds
      usd+=entry.usd
      decision=grade(task,entry.source)
      if(entry.seconds>secondsPerAttempt) decision={...decision,accepted:false,timeout:true}
      if(decision.unintended!=null) unintended=unintended||decision.unintended
      trace.push({id,attempt:entry.attempt,seconds:entry.seconds,usd:entry.usd,
        sourceSha256:hash(entry.source),...decision})
    }
    if(!decision?.accepted&&log.length!==budget) throw Error('Incomplete trial or unmatched budget')
    rows.push({id,model,arm,task,budget,attempts:log.length,seconds,usd,accepted:decision.accepted,
      unintended,...(decision.editable===undefined?{}:{editable:decision.editable})})
  }
  return {config,rows,trace,summary:summarize(rows),gaps:paired(rows,config.models)}
}

// Known scripted controls exercise the full matrix without invoking any models.
export function demo() {
  const config={models:['control','delayed'],seed:'control-1',budget:2,secondsPerAttempt:30}
  const attempts=[]
  for(const {model,task,arm,sheet} of plan(config)) {
    const delay=model==='delayed'&&arm!=='visual'
    for(let attempt=1;attempt<=config.budget;attempt++) {
      const start=performance.now()
      const correct=!delay || (attempt===2 && task!=='canal')
      const source=correct?answer(task):structuredClone(sheet.source)
      const seconds=(performance.now()-start)/1000
      attempts.push({id:sheet.id,attempt,seconds,usd:0,source})
      if(correct) break
    }
  }
  return {synthetic:true,...evaluate(config,attempts)}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const action=process.argv[2]??'summarize'
  const input=action==='demo'?null:JSON.parse(readFileSync(0,'utf8'))
  if(!['plan','summarize','evaluate','grade','demo'].includes(action)) throw Error('Unknown benchmark action')
  const result=action==='plan'?plan(input):action==='evaluate'?evaluate(input.config,input.attempts):
    action==='grade'?grade(input.task,input.source):action==='demo'?demo():summarize(input)
  console.log(JSON.stringify(result,null,2))
}
