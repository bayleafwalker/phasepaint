// Aggregate Linux memory for the processes of a single Chromium instance.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

export async function memory(send){
  const {processInfo}=await send('SystemInfo.getProcessInfo')
  const result={pss:0,rss:0,renderers:0,private:0}
  for(const {id,type} of processInfo){
    let text
    try{text=readFileSync('/proc/'+id+'/smaps_rollup','utf8')}
    catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')continue;throw e}
    const pss=Number(text.match(/^Pss:\s+(\d+)/m)[1])*1024
    result.pss+=pss
    for(const key of ['Private_Clean','Private_Dirty']){
      const row=text.split('\n').find(line=>line.startsWith(key+':'))
      result.private+=Number(row.trim().split(/\s+/)[1])*1024
    }
    result.rss+=Number(text.match(/^Rss:\s+(\d+)/m)[1])*1024
    if(type==='renderer')result.renderers+=pss
  }
  assert(result.renderers>0)
  return result
}
