// An independent reader of this experiment's observations. A monotonic
// timestamp and a line number identify a decision. Never sort equal times.
import assert from 'node:assert/strict'
import {record} from '../../recording/trace.mjs'
import {makeCapture} from '../../host/capture.mjs'

const ms=1_000_000,step=100*ms
const bits={arrive:1,start:2,ack:4,dead:8,delay:16,rejoin:16}
const name=id=>id<0?'B'+(-id):'A'+id
const arrivals=[1,2,3,4,5,6,7,8,9,10,-1,-2,-3,-4,-5,-6,-7,-8]

export function readLog(text){
  assert.ok(text.length<8192&&text.endsWith('\n'),'Incomplete observation')
  const rows=text.slice(0,-1).split('\n')
  assert.ok(rows.length<=80,'Overlong observation')
  return rows.map((row,index)=>{
    const fields=/^([0-9]{1,12})\t(arrive|open|start|classify|ack|dead|delay|rejoin)\t(-?[0-9]{1,2})\t([0-5])\t([0-3])$/.exec(row)
    assert.ok(fields,'Malformed record '+(index+1))
    const [,ns,kind,id,worker,attempt]=fields
    return {ns:+ns,kind,id:+id,worker:+worker,attempt:+attempt}
  })
}

export function replay(text,{priority=false,hold=false}={}){
  const events=readLog(text)
  const jobs=new Map(),workers=new Map(),samples=[]
  let last=-1,previous=0,opened=false,classified=false,mask=0,claims=0
  const firstIn=lane=>(priority&&lane.find(item=>item.id===-8))||lane[0]
  // Reconstruct eligibility by the ordinal of each admission, including
  // returns. The implementation uses two OS queues and a preferred lane.
  function ready(){
    return [...jobs.values()].filter(job=>job.state==='waiting').sort((a,b)=>a.order-b.order)
  }
  function sample(ns){
    const waiting=ready()
    const counts={delayed:0,ack:0,dead:0}
    for(const {state} of jobs.values())if(Object.hasOwn(counts,state))counts[state]++
    let age=0
    for(const lane of [1,-1]){
      const head=firstIn(waiting.filter(job=>Math.sign(job.id)===lane))
      if(head)age=Math.max(age,Math.round((ns-head.arrival)/ms))
    }
    const row=[jobs.size,waiting.length,workers.size,counts.delayed,counts.ack,counts.dead,age,mask]
    assert.equal(row[0],row.slice(1,6).reduce((a,b)=>a+b,0))
    samples.push(row)
    mask=0
  }
  for(const [index,event] of events.entries()){
    const {ns,kind,id,worker,attempt}=event
    const here='Record '+(index+1)+' at '+ns+' ns'
    function check(ok,why){if(!ok)throw Error(here+' · '+why)}
    check(ns>=previous,'clock went backwards')
    previous=ns
    while(samples.length*step<ns)sample(samples.length*step)
    if(kind==='open'||kind==='classify'){
      check(!id&&!worker&&!attempt,'unexpected policy payload')
      if(kind==='open'){
        check(!opened&&jobs.size===18&&(!hold||ns>=10_000*ms),'wrong opening')
        opened=true
      }else{
        const before=events[index-1],after=events[index+1]
        check(opened&&!classified&&((before?.id===10&&before.kind==='delay'&&before.attempt===1)||
          (after?.id===10&&after.kind==='dead'&&after.attempt===1)),'misplaced classification change')
        classified=true
      }
      continue
    }
    mask|=bits[kind]
    if(kind==='arrive'){
      check(!opened&&id===arrivals[index]&&!worker&&!attempt,'unexpected arrival')
      jobs.set(id,{id,arrival:ns,order:index,state:'waiting',attempt:0})
      continue
    }
    const job=jobs.get(id)
    check(opened&&job,'unknown or premature letter')
    if(kind==='rejoin'){
      check(!worker&&job.attempt===attempt&&job.state==='delayed'&&ns-job.end>=500*ms,
        'retry was unavailable')
      Object.assign(job,{state:'waiting',order:index})
    }else if(kind==='start'){
      const queue=ready()
      const other=queue.filter(item=>Math.sign(item.id)!==last)
      const lane=other.length?other:queue
      const first=firstIn(lane)
      check(first&&first.id===id,'expected '+(first?name(first.id):'no claim')+', saw '+name(id))
      check(worker&&!workers.has(worker)&&attempt===job.attempt+1,'invalid worker or attempt')
      last=Math.sign(id)
      workers.set(worker,id)
      Object.assign(job,{state:'busy',start:ns,attempt})
      claims++
    }else{
      check(workers.get(worker)===id&&attempt===job.attempt,'wrong owner or attempt')
      check(ns-job.start>=(id>0?50:100)*ms,'premature completion')
      const expected=id!==10?'ack':classified?'dead':'delay'
      check(kind===expected,'expected '+expected+' for '+name(id)+', saw '+kind)
      workers.delete(worker)
      Object.assign(job,{state:kind==='delay'?'delayed':kind,end:ns})
    }
  }
  assert.ok(classified&&jobs.size===18&&[...jobs.values()].every(j=>j.state==='ack'||j.state==='dead'),
    'Incomplete history')
  // Only terminal states are extended. Include a final quiet sample.
  const final=Math.max(170,Math.ceil(previous/step)+1)
  while(samples.length<=final)sample(samples.length*step)
  const trail=events.filter(e=>e.id===10)
  return {events,trail,samples,claims}
}

export function capture(run){
  const early=run.trail[2].kind==='dead'
  const frames=record(run.samples.length,8,100,i=>run.samples[i])
  return makeCapture('Two queues · classify '+(early?'before':'after')+' A10 fails',10_000,frames)
}
