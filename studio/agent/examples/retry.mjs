// Author a new drawing through the public Studio operations. The two
// snapshots are measurements in Drawing desk's existing queue exercise.
import assert from 'node:assert/strict'
import {run} from '../index.mjs'

const label=(id,x,y,w,h,text,size,tone='pine')=>({
  id,type:'text',x,y,w,h,text,size,tone,align:'start',lang:'en'
})

export async function makeRetryStudy(project='retry') {
  const {materials}=await run('discover',{compatibleWith:['drawing']})
  const read=async id=>{
    const entry=materials.find(e=>e.key==='mail/'+id)
    const opened=await run('open',entry.open)
    assert.equal(opened.digest,entry.sourceDigest)
    return (await run('export',entry.capture)).material
  }
  const pickup=await read('inbox'),delivery=await read('deliver'),loop=await read('hold')
  const end=await run('export',{project:materials.find(m=>m.key==='mail/deliver').open.project,
    revision:1,target:'delivered',format:'material'})
  const source={format:'phasepaint.drawing/1',id:'retries',title:'Reading a queue',revision:1,items:[
    label('folio',65,29,835,34,'SORTING OFFICE     /     TEN SECONDS IN',18,'ocean'),
    label('heading',65,72,846,64,'Who is still waiting?',43),
    label('legend',65,475,840,40,'The dots trace routes. The numbers show a single instant.',21,'graphite')
  ],cues:[
    {id:'attempt',title:'First attempt',caption:'Read the inbox and the delivered count. Where do failed deliveries wait?',
      items:[label('question',65,336,825,85,'A failed delivery can leave the inbox and still be waiting for another turn.',28)]},
    {id:'again',title:'Try again',caption:'The timer keeps failed deliveries separate until they return to the inbox.',
      items:[label('answer',632,325,270,115,'The timer holds messages until their next attempt.',23,'amber')]}
  ]}
  const {revision,digest}=await run('open',{project,kind:'diagram',source})
  const base={project,revision,digest}
  const binding=(signal,unit='messages')=>({signal,type:'u32',unit})
  const operations=[
    {op:'useMaterial',material:pickup,at:[65,171],ids:{inbox:'line',worker:'sorter',take:'fetch'},
      signals:{waiting:'arrived'}},
    {op:'useMaterial',material:end.material,at:[695,171],ids:{delivered:'outbox'}},
    {op:'useMaterial',material:delivery,ids:{deliver:'send'},ports:{worker:'sorter',delivered:'outbox'}},
    {op:'useMaterial',material:loop,cue:'again',at:[380,338],
      ids:{shelf:'timer',hold:'defer',rejoin:'return'},ports:{worker:'sorter',inbox:'line'}},
    {op:'rebind',id:'sorter',binding:binding('busy','workers')},
    {op:'rebind',id:'outbox',binding:binding('done')},
    {op:'rebind',id:'timer',cue:'again',binding:binding('delayed')}
  ]
  const checks=[
    ...[['retries',57,5,764,8],['valid',0,4,896,0],['missing',null,null,null,null]].flatMap(([snapshot,...counts])=>
      ['line','sorter','outbox','timer'].map((target,i)=>({kind:'object',target,snapshot,
        field:'value',value:counts[i],cue:'again'}))),
    {kind:'object',target:'return',cue:'attempt',field:'visible',value:false},
    {kind:'object',target:'return',cue:'again',field:'visible',value:true},
    {kind:'object',target:'return',cue:'again',field:'description',value:'Wait → Inbox'}
  ]
  const propose=intent=>run('edit',{...base,mode:'structure',intent,operations,checks,protect:['heading','legend']})
  const wrong=await propose('Try the arrival counter on the inbox')
  assert.equal(wrong.evidence.verification.ok,false)
  assert.equal(wrong.evidence.verification.checks[0].actual.value,900)
  await run('history',{...base,proposal:wrong.proposal,action:'reject',actor:'synthetic',
    reason:'900 messages have arrived, but only 57 are waiting in the inbox.'})
  operations[0].signals.waiting='waiting'
  const fixed=await propose('Separate messages waiting for pickup from those on the retry timer')
  assert.ok(fixed.evidence.verification.ok)
  await run('history',{...base,proposal:fixed.proposal,action:'accept',actor:'synthetic',
    reason:'Both queue observations and the missing signal agree. The retry link appears only on the second cue.'})
  return (await run('review',{project})).review.verification
}
