// The authoring build pins both assets in this trusted page. The only
// executable input is the SDK template. Painting bytes stay in a Blob.
async function start({reader,painting,view,upgrade}){
  const message=document.getElementById('message')
  const retry=document.getElementById('retry')
  async function asset({name,size,digest},signal,reload){
    const response=await fetch(name,{signal,mode:'same-origin',redirect:'error',
      cache:reload?'reload':'default',credentials:'omit'})
    if(response.status!==200||!response.body)throw Error('Asset unavailable')
    const bytes=new Uint8Array(size)
    let offset=0
    const input=response.body.getReader()
    while(true){
      const {done,value}=await input.read()
      if(done)break
      if(value.length>size-offset)throw Error('Asset exceeds declared size')
      bytes.set(value,offset)
      offset+=value.length
    }
    if(offset!==size)throw Error('Incomplete asset')
    const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    if(btoa(String.fromCharCode(...sum))!==digest)throw Error('Asset checksum mismatch')
    return bytes
  }
  function encoded(bytes){
    if(bytes.toBase64)return bytes.toBase64()
    let text=''
    for(let i=0;i<bytes.length;i+=24576)
      text+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
    return text
  }
  let shell,file
  async function open(reload){
    retry.hidden=true
    message.textContent='Opening painting…'
    const controller=new AbortController()
    try{
      if(!globalThis.crypto?.subtle)throw Error('Use HTTPS or localhost to verify this painting')
      const load=spec=>asset(spec,controller.signal,reload)
      await Promise.all([
        shell||load(reader).then(async bytes=>{
          const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
          const parts=(await new Response(stream).text()).split(/@@(?:payload|opening)@@/)
          if(parts.length!==3)throw Error('Invalid reader')
          shell=parts
        }),
        file||load(painting).then(bytes=>{file=new Blob([bytes])})
      ])
      const page=new DOMParser().parseFromString(shell.join(''),'text/html')
      const script=page.querySelector('script:not([type])')
      const slot=page.getElementById('payload')??page.getElementById('archive')
      if(!script||!slot)throw Error('Missing reader')
      script.remove()
      document.head.append(page.querySelector('style'))
      document.body.replaceChildren(...page.body.childNodes)
      slot.delivery={
        file,
        configure:upgrade?(runtime,index)=>{
          runtime.privateRenderer=true
          if(index)runtime.yieldValidation=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0))
          runtime.limits.maxPixels=upgrade.maxPixels
          runtime.limits.maxLinearBytes=upgrade.linear[index]
        }:null,
        mount:upgrade?activate=>mountDetail(slot.delivery,upgrade,asset,activate):null,
        view:view?Uint8Array.from(atob(view),c=>c.charCodeAt(0)):null,
        async exportView(record){
          const file=this.file
          // Multiples of three keep padding confined to the final slice.
          const parts=[shell[0]],step=192*1024
          for(let offset=0;offset<(file.size??file.byteLength);offset+=step){
            const slice=file instanceof Uint8Array?file.subarray(offset,offset+step):
              new Uint8Array(await file.slice(offset,offset+step).arrayBuffer())
            parts.push(new Blob([encoded(slice)]))
          }
          return new Blob([...parts,shell[1],encoded(record),shell[2]],{type:'text/html;charset=utf-8'})
        }
      }
      file=null
      const boot=document.createElement('script')
      boot.textContent=script.textContent
      document.body.append(boot)
    }catch(error){
      controller.abort()
      message.textContent=error.message
      retry.hidden=false
    }
  }
  retry.onclick=()=>open(true)
  await open(false)
}
start(JSON.parse('@@assets@@'))
