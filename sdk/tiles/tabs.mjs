// In a fresh profile, use a real second tab. Focus emulation can keep
// both pages reporting visible, so assert the observed visibility change.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function withTabs(origin,run){
  const profile=mkdtempSync(join(tmpdir(),'pt01-memory-'))
  const proc=spawn(process.env.CHROME||'chromium',['--remote-debugging-pipe','--no-default-browser-check',
    '--disable-background-networking','--no-first-run','--disable-sync','--user-data-dir='+profile,origin],
    {stdio:['ignore','ignore','ignore','pipe','pipe']})
  let pending='',id=0
  const calls=new Map()
  proc.stdio[4].setEncoding('utf8').on('data',chunk=>{
    const parts=(pending+chunk).split('\0')
    pending=parts.pop()
    for(const part of parts){
      const {id,result,error}=JSON.parse(part)
      const call=calls.get(id)
      if(!call)continue
      calls.delete(id)
      clearTimeout(call.timer)
      if(error)call.reject(Error(error.message))
      else call.resolve(result)
    }
  })
  function send(method,params={},sessionId){
    const n=++id
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error(method+' timeout')),30000)
      calls.set(n,{resolve,reject,timer})
      proc.stdio[3].write(JSON.stringify({id:n,method,params,sessionId})+'\0')
    })
  }
  try{
    let target
    for(let i=0;i<100&&!target;i++){
      target=(await send('Target.getTargets')).targetInfos.find(t=>t.url===origin)
      if(!target)await delay(50)
    }
    assert(target,'Chromium did not open the print')
    const {targetId}=target
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
    const js=async expression=>{
      const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId)
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text)
      return result.value
    }
    for(let i=0;i<100&&await js('location.href')!==origin;i++)await delay(50)
    assert.equal(await js('location.href'),origin)
    const cover=(await send('Target.createTarget',{url:'about:blank',background:true})).targetId
    async function switchTab(hidden){
      await send('Target.activateTarget',{targetId:hidden?cover:targetId})
      for(let i=0;i<50;i++){
        if(await js('document.hidden')===hidden)return
        await delay(50)
      }
      throw Error('Tab visibility did not change')
    }
    await switchTab(false)
    return await run({send,js,switchTab,sessionId})
  }finally{
    for(const {timer} of calls.values())clearTimeout(timer)
    if(proc.exitCode===null){
      const ended=once(proc,'exit')
      proc.kill()
      await ended
    }
    rmSync(profile,{recursive:true,force:true})
  }
}
