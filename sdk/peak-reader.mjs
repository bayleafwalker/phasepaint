// Linux renderer-process high-water mark, identified through a CDP trace.
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

export async function peakReader(page,cdp){
  const pids=new Set()
  const collect=({value})=>{
    for(const entry of value)if(entry.name==='pp-page')pids.add(entry.pid)
  }
  cdp.on('Tracing.dataCollected',collect)
  await cdp.send('Tracing.start',{categories:'blink.user_timing'})
  await page.evaluate(()=>performance.mark('pp-page'))
  const done=once(cdp,'Tracing.tracingComplete')
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected',collect)
  assert.equal(pids.size,1)
  const [pid]=pids
  return ()=>Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^VmHWM:\s+(\d+) kB/m)[1])
}
