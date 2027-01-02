// Carry one painting to another tool on this origin without a file dialog.
// The newest handoff replaces the last, so nothing accumulates in storage.
import {transact} from '../records.mjs'
import {toolUrl} from './shell.mjs'

const database='phasepaint.handoff',slot='next',maximum=33554432

/** Open a tool in a new tab with a painting. Call straight from a click. */
export async function send(tool,name,make){
  // Open first. Browsers block a tab that appears after an await.
  const tab=open('about:blank','_blank')
  if(!tab)throw Error('Your browser blocked the new tab. Allow pop-ups for this site and try again.')
  try{
    // A painting, or a painting with the lighting made for it.
    const made=await make(),{bytes,light}=made instanceof Uint8Array?{bytes:made}:made
    if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maximum)throw Error('This painting is too large to send. Save it as a file instead.')
    const id=crypto.randomUUID()
    await transact(database,slot,()=>({snapshot:{id,name,bytes,light},write:true}))
    const url=toolUrl(tool)
    url.searchParams.set('from',id)
    tab.location.replace(url)
  }catch(error){tab.close();throw error}
}

/** Take the painting this tab was opened with, once. Returns null when there is none. */
export async function receive(){
  const url=new URL(location.href),id=url.searchParams.get('from')
  if(!id)return null
  url.searchParams.delete('from')
  history.replaceState(null,'',url)
  if(id==='window')return fromOpener()
  let found=null
  await transact(database,slot,record=>{
    if(record?.id!==id)return {}
    found=record
    return {snapshot:null,write:true}
  })
  if(!found)throw Error('That painting has already been opened. Send it again.')
  return found
}

// Map room runs on this computer under its own address, so it cannot reach this
// site's storage. It opens the tool and passes the painting between the two
// windows. Nothing is uploaded. Only a page on this computer may send one.
const local=/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/
function fromOpener(){
  const sender=opener
  if(!sender)throw Error('The tab that sent this painting is gone. Send it again.')
  return new Promise((done,fail)=>{
    const timer=setTimeout(()=>finish(()=>fail(Error('The painting did not arrive. Send it again.'))),60000)
    function finish(result){clearTimeout(timer);removeEventListener('message',take);result()}
    function take({source,origin,data}){
      if(source!==sender||!local.test(origin)||data?.phasepaint!=='painting')return
      const {name,bytes}=data
      if(typeof name!=='string'||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maximum)
        return finish(()=>fail(Error('That painting could not be read.')))
      finish(()=>done({name:name.slice(0,120),bytes}))
    }
    addEventListener('message',take)
    sender.postMessage({phasepaint:'ready'},'*')
  })
}
