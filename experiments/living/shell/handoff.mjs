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
    const bytes=await make()
    if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maximum)throw Error('This painting is too large to send. Save it as a file instead.')
    const id=crypto.randomUUID()
    await transact(database,slot,()=>({snapshot:{id,name,bytes},write:true}))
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
  let found=null
  await transact(database,slot,record=>{
    if(record?.id!==id)return {}
    found=record
    return {snapshot:null,write:true}
  })
  if(!found)throw Error('That painting has already been opened. Send it again.')
  return found
}
