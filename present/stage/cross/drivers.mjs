// Stock browser transports, as in present/firefox-check.mjs and webkit-check.mjs.
// A command is awaited before the next one is sent.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFile} from 'node:fs/promises'
import {createServer} from 'node:net'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

// Starting a browser and loading its driver can take longer than any
// one command on a busy machine. No presentation is open at this stage.
const startupMs=60_000

async function stop(child){
  if(child.pid && child.exitCode===null && !child.signalCode){
    const done=once(child,'exit')
    child.kill()
    await done
  }
}

export async function firefox(profile,run){
  await writeFile(join(profile,'user.js'),[
    'user_pref("network.proxy.type",1);',
    'user_pref("network.proxy.http","127.0.0.1");',
    'user_pref("network.proxy.http_port",1);',
    'user_pref("network.proxy.ssl","127.0.0.1");',
    'user_pref("network.proxy.ssl_port",1);',
    'user_pref("network.proxy.no_proxies_on","localhost,127.0.0.1");',
  ].join('\n'))
  const child=spawn(process.env.FIREFOX||'firefox',[
    '-headless','-no-remote','-profile',profile,'--remote-debugging-port','0','about:blank'
  ],{stdio:['ignore','ignore','pipe']})
  let socket,id=0
  try{
    const endpoint=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Firefox BiDi unavailable')),startupMs)
      child.once('error',e=>{clearTimeout(timer);reject(e)})
      child.stderr.on('data',chunk=>{
        const m=/WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/.exec(String(chunk))
        if(m){clearTimeout(timer);resolve(m[1])}
      })
    })
    socket=new WebSocket(endpoint+'/session')
    await once(socket,'open')
    async function send(method,params={}){
      socket.send(JSON.stringify({id:++id,method,params}))
      const signal=AbortSignal.timeout(25000)
      while(true){
        const [event]=await once(socket,'message',{signal})
        const reply=JSON.parse(event.data)
        if(reply.id!==id)continue
        if(reply.type!=='success')throw Error(method+' '+reply.message)
        return reply.result
      }
    }
    const {capabilities}=await send('session.new',{capabilities:{}})
    const {contexts:[{context}]}=await send('browsingContext.getTree')
    await run({
      name:'Firefox '+capabilities.browserVersion,
      go:url=>send('browsingContext.navigate',{context,url,wait:'complete'}),
      size:(width,height)=>send('browsingContext.setViewport',{context,viewport:{width,height}}),
      async capture(){
        const {data}=await send('browsingContext.captureScreenshot',{context,origin:'document'})
        return Buffer.from(data,'base64')
      },
      async print(page,background=true){
        const {data}=await send('browsingContext.print',{context,page,background})
        return Buffer.from(data,'base64')
      },
      async evaluate(expression){
        const result=await send('script.evaluate',{target:{context},awaitPromise:true,
          expression:'Promise.resolve('+expression+').then(JSON.stringify)'})
        if(result.type!=='success')throw Error(result.exceptionDetails?.text)
        return JSON.parse(result.result.value)
      }
    })
    await send('session.end')
  }finally{socket?.close();await stop(child)}
}

export async function webkit(profile,run){
  const port=await new Promise((resolve,reject)=>{
    const server=createServer().on('error',reject)
    server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port))})
  })
  // Keep the test away from the user's session bus. An auto-started GTK
  // portal can leave a FUSE mount in the profile until Xvfb shuts down.
  const driver=spawn(process.env.WEBKIT_DRIVER||'WebKitWebDriver',['--port='+port],{
    stdio:'inherit',env:{...process.env,XDG_CACHE_HOME:profile,XDG_DATA_HOME:profile,
      DBUS_SESSION_BUS_ADDRESS:'unix:path=/dev/null',GSETTINGS_BACKEND:'memory',NO_AT_BRIDGE:'1'}
  })
  let id,failed
  driver.on('error',e=>{failed=e})
  async function request(path,data,method='POST'){
    const r=await fetch('http://127.0.0.1:'+port+path,{method,signal:AbortSignal.timeout(25000),
      ...(data&&{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})})
    const {value}=await r.json()
    if(!r.ok)throw Error(path+' '+value.message)
    return value
  }
  const call=(path,data)=>request('/session/'+id+'/'+path,data)
  try{
    const deadline=performance.now()+startupMs
    for(;;){
      if(failed)throw failed
      if(driver.exitCode!==null||driver.signalCode)throw Error('WebKit driver exited before startup')
      try{await request('/status',null,'GET');break}catch(e){
        if(performance.now()>=deadline)throw Error('WebKit driver unavailable',{cause:e})
        await delay(120)
      }
    }
    const {sessionId,capabilities}=await request('/session',{capabilities:{alwaysMatch:{browserName:'MiniBrowser'}}})
    id=sessionId
    async function evaluate(expression){
      const result=await call('execute/async',{args:[],script:
        'const done=arguments[0];Promise.resolve('+expression+').then(v=>done({value:v}),e=>done({error:String(e)}))'})
      if(result.error)throw Error(result.error)
      return result.value
    }
    await run({
      name:'WebKitGTK '+capabilities.browserVersion,
      go:url=>call('url',{url}),evaluate,
      frame:id=>call('frame',{id}),
      async capture(){
        return Buffer.from(await request('/session/'+id+'/screenshot',null,'GET'),'base64')
      },
      async size(width,height){
        const outer=await call('window/rect',{width,height})
        await delay(80)
        const [x,y]=await evaluate('[innerWidth,innerHeight]')
        if(x!==width||y!==height){
          await call('window/rect',{width:outer.width+width-x,height:outer.height+height-y})
          await delay(80)
        }
      }
    })
  }finally{
    if(id)await request('/session/'+id,null,'DELETE').catch(()=>{})
    await stop(driver)
  }
}
