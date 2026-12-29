// The position of each switch is a held Blood input. Wall time merely
// describes when the visitor changed it. Replaying a picture never commits.
export const revision='0db05376173a5fc9b4296bf04d3b7d1b6da38bda5e5bd0bffbe3e767224df3a7'
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const flags=n=>Number.isSafeInteger(n)&&n>=0&&n<=3
const check=(condition,message)=>{if(!condition)throw Error(message)}
export function empty(){
  return {version:1,revision,serial:0,epoch:0,history:[{bits:0,at:0}],index:0}
}
export function validate(state){
  check(exact(state,['version','revision','serial','epoch','history','index'])&&
    state.version===1&&state.revision===revision&&Number.isSafeInteger(state.serial)&&
    state.serial>=0&&Number.isSafeInteger(state.epoch)&&state.epoch>=0&&state.epoch<=state.serial&&
    Array.isArray(state.history)&&state.history.length>0&&state.history.length<=33&&
    Number.isInteger(state.index)&&state.index>=0&&state.index<state.history.length,
    'Unrecognized lamp record')
  for(const entry of state.history)check(exact(entry,['bits','at'])&&flags(entry.bits)&&
    Number.isSafeInteger(entry.at)&&entry.at>=0&&entry.at<=8640000000000000,'Invalid lamp position')
  return state
}
export const current=s=>s.history[s.index]
export function adjust(s,action,prior,now=Date.now()){
  validate(s)
  check(action&&prior.epoch===s.epoch,'A reset occurred in another tab. Try again.')
  const {kind}=action
  if(kind!=='switch')check(prior.serial===s.serial,'The lamps changed elsewhere. Review before retrying.')
  const next=structuredClone(s)
  next.serial++
  if(kind==='forget'){
    return validate({...empty(),serial:next.serial,epoch:next.serial})
  }else if(kind==='undo'||kind==='redo'){
    next.index+=kind==='undo'?-1:1
  }else{
    let bits=action.bits
    if(kind==='switch'){
      check([1,2].includes(action.mask)&&typeof action.on==='boolean','Invalid lamp')
      bits=action.on?current(s).bits|action.mask:current(s).bits&~action.mask
    }else check(kind==='restore'&&flags(bits),'Unknown lamp choice')
    if(bits===current(s).bits)return s
    next.history=[...s.history.slice(0,s.index+1),{bits,at:now}].slice(-33)
    next.index=next.history.length-1
  }
  return validate(next)
}

async function digest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('')
}
export async function backup(bits){
  check(flags(bits),'Invalid lamp position')
  const core={version:1,revision,bits}
  return JSON.stringify({...core,sha256:await digest(JSON.stringify(core))})
}
export async function recover(text){
  check(typeof text==='string'&&text.length<=512,'Invalid lantern file')
  const doc=JSON.parse(text)
  check(exact(doc,['version','revision','bits','sha256'])&&doc.version===1&&doc.revision===revision&&
    flags(doc.bits)&&doc.sha256===JSON.parse(await backup(doc.bits)).sha256,'Damaged or mismatched lantern file')
  return doc.bits
}

// One read/write transaction per gesture. Concurrent tabs merge distinct
// switch choices. Stale history navigation and pre-reset writes cannot win.
export async function connect(){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('phasepaint-gate',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('visits')
    req.onerror=()=>reject(req.error)
    req.onblocked=()=>reject(Error('Storage blocked'))
    req.onsuccess=()=>resolve(req.result)
  })
  db.onversionchange=()=>db.close()
  return function visit(action,prior){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('visits',action?'readwrite':'readonly')
      const table=tx.objectStore('visits')
      const req=table.get(revision)
      let result,failure
      tx.oncomplete=()=>resolve(result)
      tx.onabort=()=>reject(failure||tx.error||Error('Interrupted save'))
      req.onsuccess=()=>{
        try{
          let state
          try{state=validate(req.result===undefined?empty():req.result)}
          catch{
            check(action?.kind==='repair','Damaged lamp history. Reset it or use preview.')
            state=empty()
            state.serial=state.epoch=Date.now()
            table.put(state,revision)
            result=state
            return
          }
          result=action?adjust(state,action,prior):state
          if(result!==state)table.put(result,revision)
        }catch(e){
          failure=e
          try{tx.abort()}catch{reject(e)}
        }
      }
    })
  }
}

// All three artistic clocks and both switches travel through drawPhases.
export function vector(ms,bits){
  check(Number.isSafeInteger(ms)&&ms>=0&&flags(bits),'Invalid view')
  const t=ms%36000
  return [[t%9000,9000],[(t+1500)%3000,3000],[(t*3)%4000,4000],[bits&1,2],[bits>>1,2]]
}
