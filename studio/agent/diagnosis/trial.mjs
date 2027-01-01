import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {isDeepStrictEqual as same} from 'node:util'
import {design as first,session} from './session.mjs'
import {names,followUp,checkBoard,grade,sheet} from './panel.mjs'
import {sha} from '../study/local.mjs'

const endpoint='http://127.0.0.1:8020/v1/chat/completions'
const hash=value=>sha(JSON.stringify(value))
const second={...first,version:2,arms:['none','batch','illustrated']}

async function worker(body,ms) {
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body,redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.floor(ms)))})
  if(!response.ok) throw Error('Local inference failed HTTP '+response.status)
  const {choices,usage}=await response.json()
  const {prompt_tokens,completion_tokens}=usage
  return {raw:choices[0].message.content,usage:{prompt_tokens,completion_tokens},finish:choices[0].finish_reason}
}

export async function evaluate(record,invoke,version=record?.design?.version??1) {
  if(!record && typeof invoke!=='function') throw Error('Expected an offline diagnostic record')
  if(![1,2].includes(version)) throw Error('Expected known study version')
  const design=version===1?first:second
  const layouts=version===1?names:followUp
  const plan=design.arms.flatMap(arm=>layouts.map(name=>({arm,name,id:hash([design,name,arm,sheet(name)])})))
    .sort((a,b)=>a.id.localeCompare(b.id))
  if(record && (!same(record.design,design)||record.trials.length!==plan.length)) throw Error('Unexpected panel')
  const prior=process.env.PHASEPAINT_HOME
  const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'phasepaint-diagnosis-'))
  const trials=[]
  try {
    for(const name of layouts) checkBoard(name)
    for(const [i,{arm,name,id}] of plan.entries()) {
      const row=record?.trials[i]
      const start=performance.now()
      const {source,status,trace}=await session(version===1?arm:'sdk',sheet(name),'board-'+i,(body,turn)=>{
        if(record) {
          const receipt=row?.trace[turn]
          if(!receipt || receipt.request!==sha(body)) throw Error('Request or observation changed')
          return receipt
        }
        return invoke(body,design.seconds*1000-(performance.now()-start))
      },version===1?'none':arm)
      const seconds=record?row.seconds:(performance.now()-start)/1000
      if(!Number.isFinite(seconds)||seconds<=0) throw Error('Invalid duration')
      const outcome=grade(name,source)
      if(seconds>design.seconds) Object.assign(outcome,{accepted:false,timeout:true})
      const trial={id,arm,name,status,seconds,trace,sourceDigest:hash(source),...outcome}
      if(record&&!same(trial,row)) throw Error('Replayed result changed')
      if(!record) console.error(arm,name,status,trace.length,trial.accepted,seconds.toFixed(2))
      trials.push(trial)
    }
  } finally {
    if(prior===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=prior
    rmSync(home,{force:true,recursive:true})
  }
  const summary=design.arms.map(arm=>{
    const runs=trials.filter(t=>t.arm===arm)
    const steps=runs.flatMap(t=>t.trace)
    const count=fn=>runs.filter(fn).length
    return {arm,accepted:count(t=>t.accepted),tasks:runs.length,
      observations:steps.filter(r=>r.observation).length,
      ...(version===2&&{supplied:runs.length*(arm==='none'?0:arm==='batch'?1:2)}),
      promptTokens:steps.reduce((a,b)=>a+b.usage.prompt_tokens,0),
      completionTokens:steps.reduce((a,b)=>a+b.usage.completion_tokens,0),
      seconds:runs.reduce((a,b)=>a+b.seconds,0)}
  })
  if(record&&!same(summary,record.summary)) throw Error('Changed summary')
  return {design,trials,summary}
}

if(import.meta.main) {
  const [action,file]=process.argv.slice(2)
  if(action==='--run-worker-fast'||action==='--run-batch') {
    if(!file||existsSync(file)) throw Error('Use a new receipt path')
    const data=await evaluate(null,worker,action==='--run-batch'?2:1)
    writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
    console.log(JSON.stringify(data.summary))
  } else {
    const archive=action??new URL('receipts.json',import.meta.url)
    console.log((await evaluate(JSON.parse(readFileSync(archive,'utf8')))).summary)
  }
}
