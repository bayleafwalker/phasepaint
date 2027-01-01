// The author can ask for observations and submit exactly one short list of
// corrections. An isolated project is chosen by the evaluator, never by the
// model. No user paths, commands or general-purpose MCP requests are accepted.
import {readFileSync} from 'node:fs'
import {dispatch} from '../mcp.mjs'
import {projectRunner} from '../http.mjs'
import {sha,settings} from '../study/local.mjs'

const review=readFileSync(new URL('../study/reference/review.md',import.meta.url),'utf8')
export const design={
  version:1,arms:['docs','skills','sdk','visual'],draws:4,seconds:180,tokens:1400,
  settings:{...settings,seed:577,max_tokens:480}
}

const exact=(a,keys)=>a!=null&&typeof a==='object'&&!Array.isArray(a)&&
  Object.keys(a).length===keys.length&&keys.every(k=>Object.hasOwn(a,k))
const structured=data=>JSON.stringify(data)
const hash=data=>sha(structured(data))

export function parse(text) {
  if(typeof text!=='string'||text.length>4096||/<\/?think>/i.test(text)) throw Error('Expected final JSON only')
  let answer
  try { answer=JSON.parse(text) } catch { return null }
  if(exact(answer,['inspect'])&&Array.isArray(answer.inspect)&&answer.inspect.length===2&&answer.inspect.every(Number.isSafeInteger))
    return answer
  if(exact(answer,['render'])&&['frame','ownership'].includes(answer.render)) return answer
  if(exact(answer,['submit'])&&Array.isArray(answer.submit)&&answer.submit.length<=6&&
    answer.submit.every(e=>exact(e,['id','clock'])&&typeof e.id==='string'&&['wind','signal'].includes(e.clock))&&
    new Set(answer.submit.map(e=>e.id)).size===answer.submit.length) return answer
  return null
}

async function call(execute,name,args) {
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_'+name,arguments:args}},execute)
  if(!result||result.isError) throw Error(result?.content[0].text??'Invalid tool')
  return result
}

async function observe(execute,project,action) {
  if(action.inspect) {
    const {structuredContent}=await call(execute,'inspect',{project,pixel:action.inspect})
    const {owners,visible,phases}=structuredContent.inspection
    return {text:structured({pixel:action.inspect,phases,visible,owners})}
  }
  const {structuredContent,content}=await call(execute,'render',{project,mode:action.render,scale:18})
  const image=content.find(c=>c.type==='image')
  const text=structured({description:'Both clocks at zero, top-left origin, 18× magnification.',
    mode:action.render,legend:structuredContent.legend})
  return {text,image:{type:'image_url',image_url:{url:'data:image/png;base64,'+image.data}}}
}

export async function session(arm,sheet,project,respond,prefetch='none') {
  if(!design.arms.includes(arm)) throw Error('Invalid diagnostic arm')
  if(!['none','batch','illustrated'].includes(prefetch)) throw Error('Invalid observation mode')
  const sdk=['sdk','visual'].includes(arm), visual=arm==='visual'
  const execute=projectRunner({project,access:'edit'})
  const {structuredContent:{revision,digest}}=await call(execute,'open',{project,kind:'painting',source:sheet.source})
  const blocks=[
    'Living v2. Each clock independently chooses a pose by floor(turn * pose count). Each path is an array of integer [dx,dy] offsets from rect [left,top,width,height]. Coverage is a base64 row-major byte per pixel in that rect, 255 for paint and 0 for a hole. Later layers cover earlier layers. Top-left origin, coordinates in source pixels.',
    arm!=='docs'?'Background reading from a different example:\n'+review:'',
    'Brief and source:\n'+structured(sheet),
    'Return exactly one JSON action. Submit once as {"submit":[{"id":"layer-id","clock":"required-clock"}]} listing only changes. If none are needed submit {"submit":[]}. No prose.',
    sdk?'Before submitting you can request up to four observations, one per turn. To inspect the front-to-back owners at zero phases send {"inspect":[x,y]}. You will receive a fresh response and may continue.':'',
    visual?'You may also request {"render":"frame"} or {"render":"ownership"} for a different view.':''
  ].filter(Boolean)
  const messages=[
    {role:'system',content:'You are an author correcting one Phasepaint painting. Return only a single JSON action, following the instructions after the source. Never execute code.'},
    {role:'user',content:blocks.join('\n\n')}
  ]
  let draws=design.draws
  if(prefetch!=='none') {
    // Only the explicit pixel marks in the author's brief are available.
    const pixels=Array.from(sheet.brief.matchAll(/\[\d+,\d+\]/g),m=>JSON.parse(m[0]))
    const {structuredContent}=await call(execute,'inspect',{project,pixels})
    const {phases,samples}=structuredContent.inspection
    const observation={phases,samples}
    draws--
    const illustrated=prefetch==='illustrated'
    if(illustrated) draws--
    const text=messages[1].content.replace('up to four observations','up to '+draws+' more observations')+
      '\nStudio inspection of the marked pixels, front to back:\n'+structured(observation)
    if(illustrated) {
      const picture=await observe(execute,project,{render:'ownership'})
      messages[1].content=[{type:'text',text:text+'\n'+picture.text},picture.image]
    } else messages[1].content=text
  }
  const trace=[]
  let remaining=design.tokens
  const stop=(status,source=null)=>({status,source,trace})
  for(let turn=0;turn<=draws;turn++) {
    if(!remaining) return stop('token-limit')
    const request={...design.settings,max_tokens:Math.min(design.settings.max_tokens,remaining),messages}
    const body=structured(request)
    const {raw,usage,finish}=await respond(body,turn)
    if(!Number.isSafeInteger(usage.completion_tokens)||usage.completion_tokens<0) throw Error('Missing token usage')
    remaining-=usage.completion_tokens
    const action=parse(raw)
    const record={request:sha(body),raw,finish,usage}
    trace.push(record)
    if(remaining<0||finish!=='stop'||!action) return stop('invalid-response')
    if(action.submit) {
      if(!action.submit.length) return stop('no-edit',sheet.source)
      const operations=action.submit.map(({id,clock})=>({op:'set',id,field:'clock',value:clock}))
      let proposal
      try {
        const {structuredContent}=await call(execute,'edit',{project,revision,digest,intent:sheet.brief,operations})
        proposal=structuredContent.proposal
      } catch(error) {
        record.error=error.message
        return stop('invalid-edit')
      }
      const {structuredContent}=await call(execute,'export',{project,proposal})
      return stop('staged',structuredContent.source)
    }
    if(!sdk||(!visual&&action.render)||turn===draws) return stop('outside-budget')
    let observation
    try { observation=await observe(execute,project,action) }
    catch(error) { observation={text:structured({error:error.message})} }
    const {text,image}=observation
    record.observation=hash(observation)
    const prompt=text+'\nRemaining observations: '+(draws-turn-1)+'. Submit as soon as ready.'
    messages.push({role:'assistant',content:raw},
      {role:'user',content:image?[{type:'text',text:prompt},image]:prompt})
  }
}
