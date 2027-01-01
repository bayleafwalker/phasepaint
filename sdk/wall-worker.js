// Generated with a fixed set of trusted host and SDK assets.
const files=/*manifest*/null
const version=/*version*/null
const scope=self.registration.scope
const prefix='phasepaint-wall:'+encodeURIComponent(scope)+':'
const cacheName=prefix+version
const paths=new Map(files.map(([path,integrity])=>[path==='index.html'?scope:new URL(path,scope).href,integrity]))
const home=new URL('index.html',scope).href

async function fill(){
  const cache=await caches.open(cacheName)
  const requests=[...paths].map(([url,integrity])=>new Request(url,{
    integrity,cache:'no-store',mode:'same-origin',redirect:'error',credentials:'omit'
  }))
  await cache.addAll(requests)
}
self.addEventListener('install',event=>{
  // addAll commits one batch. Never retire the previous release during
  // installation or activate over an open page using the old modules.
  event.waitUntil(fill())
})
self.addEventListener('message',event=>{
  const port=event.ports[0]
  if(!port||!['wall-check','wall-repair'].includes(event.data))return
  event.waitUntil((async()=>{
    try{
      if(event.data==='wall-repair')await fill()
      const cache=await caches.open(cacheName)
      const urls=new Set((await cache.keys()).map(request=>request.url))
      port.postMessage([...paths.keys()].every(url=>urls.has(url)))
    }catch{port.postMessage(false)}
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()){
      if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||request.headers.has('range'))return
  const url=request.url===home?scope:request.url
  if(!paths.has(url))return
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    const saved=await cache.match(url)
    if(saved)return saved
    // A user may clear the cache while the worker is still registered.
    // Refill only a verified asset of this same release.
    const response=await fetch(url,{integrity:paths.get(url),mode:'same-origin',
      cache:'no-store',redirect:'error',credentials:'omit'})
    if(!response.ok)return Response.error()
    await cache.put(url,response.clone())
    return response
  })())
})
