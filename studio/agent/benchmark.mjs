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

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(summarize(JSON.parse(readFileSync(0,'utf8'))),null,2))
