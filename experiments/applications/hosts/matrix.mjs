// Fixed 32 × 32 top-left row-major RGB test profile. The bytes are digital
// requests, before PWM, brightness limiting, wiring order or electrical output.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {locationFor} from '../../living/library.mjs'
import {wallSample} from './hosts.mjs'
import {mapToLed} from './led.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'

const file=path=>readFileSync(new URL('../../living/'+path,import.meta.url))
const gcd=(a,b)=>b?gcd(b,a%b):a
export const frameSize=32*32*3
export function fixture(id){
  const packed=file(locationFor(id))
  const hash=createHash('sha256').update(packed).digest('hex')
  if(hash!==JSON.parse(file('programs.json'))[id][1])throw Error('Stale pack')
  const decoded=gunzipSync(packed,{maxOutputLength:32*1024**2})
  const word=i=>decoded.readUInt32LE(4*i)
  const width=word(1),height=word(2),hz=word(3)
  let loop=1
  for(let i=8;i<8+3*word(4);i+=3){
    const period=word(i)/gcd(word(i),word(i+1))
    loop=loop/gcd(loop,period)*period
    if(!Number.isSafeInteger(loop)||loop<1||loop>1_000_000)throw Error('Profile loop exceeds budget')
  }
  if(hz!==144||width*height*4*loop>2e9)throw Error('Unexpected profile')
  return {packed,decoded,hash,width,height,hz,loop}
}

export async function nodeReader(id){
  const f=fixture(id)
  const program=await openProgram(file('lifeblood/life.wasm'),f.decoded)
  return ms=>Buffer.from(mapToLed(program.draw(wallSample(ms,program.hz)),f.width,f.height))
}

// Scenario clocks reset to fresh estimates at quarter-hour boundaries.
// These are illustrative parameters, not hardware measurements.
export function* observations(boot){
  if(!Number.isInteger(boot)||boot<0||boot>3)throw RangeError('Invalid boot')
  const start=1767225600000+boot*900000
  const offsets=[[-2,3],[2,-3],[-1,1],[0,0]][boot]
  for(let t=0;t<900000;t+=1013){
    const utc=start+t
    yield {utc,a:utc+offsets[0]+Math.trunc(t*-18/1e6),b:utc+offsets[1]+Math.trunc(t*22/1e6)}
  }
}

export function changed(a,b){
  if(a.length!==frameSize||b.length!==frameSize)throw Error('Wrong RGB length')
  if(a.equals(b))return 0
  let count=0
  for(let i=0;i<frameSize;i+=3)
    if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2])count++
  return count
}

export function summarize(pairs,hz){
  let observations=0,skewMs=0,sampleGap=0,changedPairs=0,maxPixels=0
  for(const {a,b,left,right} of pairs){
    const distance=Number(wallSample(a,hz)-wallSample(b,hz))
    const pixels=changed(left,right)
    if(!distance&&pixels)throw Error('Unequal RGB at identical sample')
    observations++
    skewMs=Math.max(skewMs,Math.abs(a-b))
    sampleGap=Math.max(sampleGap,Math.abs(distance))
    if(pixels)changedPairs++
    maxPixels=Math.max(maxPixels,pixels)
  }
  return {observations,skewMs,sampleGap,changedPairs,maxPixels}
}

export async function validateCapture(doc){
  if(doc?.version!==1||doc.profile!=='rgb32-gamma22'||
     !Array.isArray(doc.records)||!doc.records.length||doc.records.length>1024)
    throw Error('Expected 1..1024 paired RGB observations')
  const {hash,hz}=fixture(doc.id)
  if(hash!==doc.packSha256)throw Error('Wrong capture pack')
  const draw=await nodeReader(doc.id)
  let previous=-1,maxReferenceOffsetMs=0
  const pairs=doc.records.map(({utc,a,b},index)=>{
    if(!Number.isSafeInteger(utc)||utc<=previous)throw Error('Reference milliseconds must increase')
    previous=utc
    function verify(side,label){
      if(!Number.isSafeInteger(side?.ms)||side.ms<0||typeof side.rgb!=='string'||
         side.rgb.length!==4096||!/^[a-zA-Z0-9+/]+$/.test(side.rgb))throw Error('Invalid capture sample')
      const actual=Buffer.from(side.rgb,'base64'),expected=draw(side.ms)
      const i=actual.findIndex((value,i)=>value!==expected[i])
      if(i!==-1)throw Error('Record '+index+' '+label+' differs at pixel '+Math.floor(i/3)+' channel '+'RGB'[i%3])
      maxReferenceOffsetMs=Math.max(maxReferenceOffsetMs,Math.abs(utc-side.ms))
      return actual
    }
    return {left:verify(a,'a'),right:verify(b,'b'),a:a.ms,b:b.ms}
  })
  return {id:doc.id,...summarize(pairs,hz),maxReferenceOffsetMs}
}
