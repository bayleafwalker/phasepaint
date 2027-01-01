import {writeFileSync,readFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {plan,checkSheet,evaluate} from '../benchmark.mjs'
import {request,settings,sha} from './local.mjs'

const endpoint='http://127.0.0.1:8020/v1/chat/completions'
export const config={models:[settings.model],seed:'worker-fast-01',budget:1,secondsPerAttempt:300}
const output=new URL('pilot-worker-fast.json',import.meta.url)

// Persist the final source answer only. Never retain reasoning or server metadata.
export function parseAnswer(text) {
  if(typeof text!=='string'||/<\/?think>/i.test(text)) throw Error('Expected only final JSON')
  try { return JSON.parse(text) } catch { return null }
}

async function collect(destination) {
  if(!destination || existsSync(destination)) throw Error('Use a fresh pilot output path')
  const attempts=[],receipts=[]
  for(const {arm,task,sheet} of plan(config)) {
    checkSheet(config,sheet)
    const start=performance.now()
    const {body,evidence}=await request(arm,sheet)
    const prepared=performance.now()
    const response=await fetch(endpoint,{
      method:'POST',redirect:'error',headers:{'content-type':'application/json'},body,
      signal:AbortSignal.timeout(config.secondsPerAttempt*1000)
    })
    if(!response.ok) throw Error('Loopback request failed with status '+response.status)
    const reply=await response.json()
    const seconds=(performance.now()-start)/1000
    const choice=reply.choices[0]
    const raw=choice.message.content ?? ""
    const source=parseAnswer(raw)
    const {prompt_tokens,completion_tokens,total_tokens}=reply.usage??{}
    attempts.push({id:sheet.id,attempt:1,seconds,usd:0,source})
    receipts.push({id:sheet.id,arm,task,preparationSeconds:(prepared-start)/1000,
      seconds,evidence,usage:{prompt_tokens,completion_tokens,total_tokens},
      finish:choice.finish_reason,raw,answerSha256:sha(raw)})
    console.error(task,arm,choice.finish_reason,completion_tokens,seconds.toFixed(2))
  }
  const result=evaluate(config,attempts)
  const record={config,settings,receipts,trace:result.trace,summary:result.summary}
  writeFileSync(destination,JSON.stringify(record,null,2)+'\n',{flag:'wx'})
  return result.summary
}

export function replay(record) {
  const expected=plan(config)
  if(!same(record.config,config)||!same(record.settings,settings)||record.receipts.length!==expected.length)
    throw Error('Mismatched pilot design')
  const attempts=record.receipts.map(({id,arm,task,raw,answerSha256,seconds},i)=>{
    const trial=expected[i]
    if(sha(raw)!==answerSha256||id!==trial.sheet.id||task!==trial.task||arm!==trial.arm)
      throw Error('Mismatched pilot receipt')
    return {id,attempt:1,seconds,usd:0,source:parseAnswer(raw)}
  })
  const {trace,summary}=evaluate(config,attempts)
  if(!same(trace,record.trace)||!same(summary,record.summary)) throw Error('Pilot decisions changed')
  return summary
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const summary=process.argv[2]==='--run-worker-fast' ? await collect(process.argv[3]) :
    replay(JSON.parse(readFileSync(output,'utf8')))
  console.log(JSON.stringify(summary))
}
