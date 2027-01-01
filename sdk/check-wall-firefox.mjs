import {withFirefoxProfile} from '../assurance/firefox.mjs'
import assert from 'node:assert/strict'

// Use the same on-disk gallery and controls as the Chromium check. Keep
// only the profile, never a browsing context, across the server shutdown.
export async function firefoxWall({url,files,stop,check,expected}){
  await withFirefoxProfile(async launch=>{
    let saved
    for(const offline of [false,true]){
      if(offline)await stop()
      await launch(async({send,context,capabilities})=>{
        await send('browsingContext.navigate',{context,url,wait:'complete'})
        const evalPage=async expression=>{
          const reply=await send('script.evaluate',{target:{context},awaitPromise:true,expression})
          assert.equal(reply.type,'success',reply.exceptionDetails?.text)
          return reply.result
        }
        const run=async fn=>{
          const result=await evalPage(`(async()=>JSON.stringify(await (${fn})()))()`)
          return JSON.parse(result.value)
        }
        const wait=async selector=>{
          const text=await run(`async()=>{
            const end=performance.now()+30000
            while(!document.querySelector(${JSON.stringify(selector)})){
              if(performance.now()>end)return document.body.innerText
              await new Promise(resolve=>setTimeout(resolve,30))
            }
            return ''
          }`)
          assert.equal(text,'')
        }
        if(!offline){
          await wait('#install:enabled')
          await evalPage("document.querySelector('#install').click()")
          await wait('#install[hidden]')
          const {sharedId}=await evalPage("document.querySelector('#files')")
          await send('input.setFiles',{context,element:{sharedId},files})
          await wait('#play:enabled')
        }
        await wait('#play:enabled')
        const page={
          waitForSelector:wait,
          innerText:async selector=>(await evalPage('document.querySelector('+JSON.stringify(selector)+').innerText')).value,
          evaluate:run
        }
        if(!offline){
          if(expected){
            assert.deepEqual(await check(page),expected)
            console.log('Chromium backup restored in Firefox')
          }
          await evalPage("document.querySelector('#play').click()")
          await wait('#play:enabled')
          await evalPage('new Promise(resolve=>setTimeout(resolve,200))')
          await evalPage("document.querySelector('#play').click()")
          await wait('#play:enabled')
        }
        const mark=await check(page)
        if(offline)assert.deepEqual(mark,saved)
        else saved=mark
        console.log('Firefox',capabilities.browserVersion,offline?'restarted without origin':'installed',mark.length)
      },60000)
    }
  })
}
