import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const modes=['paused','canvas','packed','resident','compact','nvdec']
export const orders=modes.map((_,i)=>[0,1,5,2,4,3].map(n=>modes[(n+i)%6]))
export function validate(row){
  assert(['coalglow','rainlight'].includes(row.name)&&modes.includes(row.mode))
  assert(Number.isInteger(row.block)&&row.block>=0&&row.block<6&&row.offset===row.block*540)
  for(const key of ['seconds','milliseconds','millijoules','watts','maxPollGapMs','startOffsetMs','endOffsetMs','gpu','memory','decoder'])
    assert(Number.isFinite(row[key])&&row[key]>=0,key)
  for(const key of ['first','last','changes','reads'])assert(Number.isSafeInteger(row[key])&&row[key]>=0,key)
  assert(row.changes<row.reads)
  assert(row.seconds>3.5&&row.seconds<4.6)
  assert(row.milliseconds>=3100&&row.milliseconds<=row.seconds*1000)
  assert(row.millijoules>0&&Math.abs(row.watts-row.millijoules/row.milliseconds)<.001)
  assert(row.changes>=10&&row.maxPollGapMs<=100&&row.startOffsetMs<350&&row.endOffsetMs<350)
  for(const k of ['gpu','memory','decoder'])assert(row[k]>=0&&row[k]<=100)
  assert(Number.isInteger(row.draws)&&row.draws>=0)
  if(row.mode==='nvdec'){
    assert(row.first>=120&&row.last>=360&&row.draws===row.last-row.first)
    assert(Math.abs(row.draws/row.seconds-60)<4)
  }else{
    assert(Number.isInteger(row.late)&&row.late>=0)
    assert(row.first===0&&Number.isInteger(row.last)&&row.last<240&&row.last>=210)
    if(row.mode==='paused')assert.equal(row.draws,0)
    else assert(row.draws>0&&row.draws+row.late===row.last+1)
  }
}
function stats(values){
  const round=x=>Math.round(x*100)/100
  const mean=values.reduce((a,b)=>a+b)/values.length
  return {mean:round(mean),min:round(Math.min(...values)),max:round(Math.max(...values)),
    sd:round(Math.sqrt(values.reduce((s,n)=>s+(n-mean)**2,0)/(values.length-1)))}
}
export function summarize(input){
  const rows=input.slice()
  const {prints}=JSON.parse(readFileSync(new URL('./minute-results.json',import.meta.url)))
  const result={}
  for(const name of ['coalglow','rainlight']){
    const meta=rows.shift()
    assert(meta.name===name&&meta.meta.device.includes('3090')&&meta.info.device.includes('3090'))
    assert.equal(meta.edition,prints[name].edition)
    assert.match(meta.wasm,/^[0-9a-f]{64}$/)
    for(const key of ['browser','info','wasm'])assert.deepEqual(meta[key],input[0][key])
    assert(meta.info.driver&&meta.browser)
    assert(meta.meta.compact>0&&meta.meta.original>=meta.meta.compact)
    const groups=orders.map((order,block)=>Object.fromEntries(order.map(mode=>{
      const row=rows.shift()
      validate(row)
      assert(row.mode===mode&&row.block===block&&row.name===name)
      return [mode,row]
    })))
    result[name]=Object.fromEntries(modes.map(mode=>[mode,{
      watts:stats(groups.map(g=>g[mode].watts)),
      abovePaused:stats(groups.map(g=>g[mode].watts-g.paused.watts)),
      samplesPerSecond:stats(groups.map(g=>g[mode].draws/g[mode].seconds)),
      decoder:stats(groups.map(g=>g[mode].decoder))
    }]))
  }
  assert.equal(rows.length,0)
  return result
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(JSON.stringify(summarize(readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse)),null,2))
