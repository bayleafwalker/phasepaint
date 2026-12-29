import {common} from './figures.mjs'

const fail=label=>{throw Error('Invalid '+label)}
const check=(condition,label)=>{if(!condition)fail(label)}
const exact=(obj,keys)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  JSON.stringify(Object.keys(obj).sort())===JSON.stringify(keys.split(' ').sort()),'fields')
const uint=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
export const parts=['crossing','current','wind']
export const rates=['half','authored','double']
export const readers={
  wave:[{slope:2},{slope:-4},{slope:-2}],bells:[{a:6,b:9},{a:8,b:12},{a:7,b:10}]
}

export function plan(mode,slot,seed,kit=null){
  check(uint(slot,3)&&uint(seed,4294967295),'assignment')
  // Reproducible Fisher–Yates order. This generator only assigns items.
  let state=seed
  function shuffle(items){
    const out=[...items]
    for(let i=out.length-1;i>0;i--){
      state=(Math.imul(state,1664525)+1013904223)>>>0
      const j=Math.floor((state/4294967296)*(i+1))
      ;[out[i],out[j]]=[out[j],out[i]]
    }
    return out
  }
  if(mode==='reader'){
    const order=shuffle(['wave','bells'])
    return [0,1].flatMap(k=>order.map(id=>({
      id,interactive:!!((slot+k)%2),variant:((slot>>1)+(id==='bells'?1:0)+k)%2
    }))).concat(order.map(id=>({id,interactive:false,variant:2})))
  }
  if(mode==='artist')return shuffle(parts).map(id=>({id,order:shuffle(rates)}))
  if(mode==='harbour'&&kit)return shuffle(kit.tasks).map(t=>({id:t.id,order:shuffle([0,1,2])}))
  fail('study')
}

// At a given tick, adjust just one clock by an exact power of two.
export function ferryPose(id,rate,tick){
  check(parts.includes(id)&&rates.includes(rate)&&uint(tick,86400),'performance input')
  return [1152,240,432].map((period,i)=>parts[i]!==id?[tick,period]:
    [rate==='double'?2*tick:tick,rate==='half'?2*period:period])
}

export function grade({id,variant},answers){
  const q=readers[id][variant]
  if(id==='wave'){
    exact(answers,'farther direction distance')
    check(typeof answers.distance==='string'&&['top','bottom','equal','unsure'].includes(answers.farther)&&
      ['left','right','unsure'].includes(answers.direction)&&
      /^(?:\d{1,3}|unsure)$/.test(answers.distance),'wave answer')
    return {farther:answers.farther==='top',direction:answers.direction===(q.slope<0?'left':'right'),
      distance:Number(answers.distance)===Math.abs(16/q.slope)}
  }
  exact(answers,'seconds')
  check(typeof answers.seconds==='string'&&/^(?:\d{1,3}|unsure)$/.test(answers.seconds),'clock answer')
  return {seconds:Number(answers.seconds)===common(q.a,q.b)}
}

export function verifyResponse(data,kit=null){
  exact(data,'version kind id mode slot seed revision rows')
  check(data.version===1&&['participant','synthetic'].includes(data.kind)&&
    /^[0-9a-f]{32}$/.test(data.id)&&typeof data.id==='string','response header')
  check(typeof data.revision==='string'&&(data.mode==='reader'?data.revision==='figures-1':
    /^[a-f0-9]{64}$/.test(data.revision)),'asset revision')
  const tasks=plan(data.mode,data.slot,data.seed,kit)
  check(Array.isArray(data.rows)&&data.rows.length===tasks.length,'response count')
  data.rows.forEach((row,i)=>{
    const task=tasks[i]
    exact(row,'task activeMs pauses actions answers note')
    check(JSON.stringify(row.task)===JSON.stringify(task),'task order')
    check(typeof row.note==='string'&&row.note.length<=1200&&uint(row.activeMs,7*86400000)&&
      uint(row.pauses,1e6)&&uint(row.actions,1e6),'feedback')
    if(data.mode==='reader'){
      check(task.interactive||row.actions===0,'still controls')
      grade(task,row.answers)
    }else{
      check(Array.isArray(row.answers)&&row.answers.length===3,'ratings')
      row.answers.forEach((a,j)=>{
        const missing=data.mode==='harbour'&&!kit.tasks.find(t=>t.id===task.id).packs[task.order[j]]
        if(missing){check(a===null,'unrenderable rating');return}
        exact(a,'readability appeal')
        for(const v of Object.values(a))check(typeof v==='string'&&/^[1-5]$/.test(v),'rating')
      })
    }
  })
  return data
}

export function aggregate(inputs,kit=null){
  check(inputs.length>0,'empty batch')
  const {kind,mode,revision}=inputs[0],seen=new Set(),results={},slots=[0,0,0,0]
  const add=(id,field,n)=>{
    const group=(results[id]??={})
    const entry=(group[field]??={count:0,sum:0})
    entry.count++;entry.sum+=n
  }
  for(const entry of inputs){
    verifyResponse(entry,kit)
    check(entry.kind===kind&&entry.mode===mode&&entry.revision===revision,'mixed batch')
    check(!seen.has(entry.id),'duplicate response')
    seen.add(entry.id);slots[entry.slot]++
    for(const row of entry.rows){
      const {task,answers}=row
      if(mode==='reader'){
        const label=task.id+'-'+(task.variant===2?'transfer':task.interactive?'interactive':'still')
        for(const [field,right] of Object.entries(grade(task,answers)))add(label,field,Number(right))
        add(label,'activeMs',row.activeMs)
        add(label,'actions',row.actions)
        add(label,'pauses',row.pauses)
      }else{
        add(task.id,'activeMs',row.activeMs)
        add(task.id,'actions',row.actions)
        add(task.id,'pauses',row.pauses)
        const review=task.order.map((v,i)=>[v,answers[i]])
        for(const [candidate,score] of review){
          const label=task.id+'-'+candidate
          add(label,'available',Number(!!score))
          if(!score)continue
          for(const [criterion,n] of Object.entries(score)){
            add(label,criterion,Number(n))
            const peers=review.filter(([,a])=>a)
            if(peers.length<2)continue
            const greater=peers.filter(([,a])=>a[criterion]>n).length
            const equal=peers.filter(([,a])=>a[criterion]===n).length
            add(label,criterion+'Rank',1+greater+(equal-1)/2)
          }
        }
      }
    }
  }
  for(const group of Object.values(results))for(const item of Object.values(group))item.mean=item.sum/item.count
  return {kind,mode,revision,responses:seen.size,slots,results}
}
