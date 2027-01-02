import {profileFor} from './drivers.mjs'
import {pack,unpack,MAX_BYTES} from './bundle.mjs'
const encode=s=>new TextEncoder().encode(JSON.stringify(s))
const decode=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
function check(scenes){
  if(!Array.isArray(scenes)||!scenes.length||scenes.length>8)throw Error('Use 1–8 scenes')
  if(new Set(scenes.map(s=>s.id)).size!==scenes.length)throw Error('Duplicate scene id')
}
export async function collect(scenes){
  check(scenes)
  const entries=[]
  for(const scene of scenes)entries.push(decode(await pack(scene)))
  const bytes=encode({collection:1,entries})
  if(bytes.length>MAX_BYTES)throw Error('Collection exceeds 32 MiB')
  return bytes
}
export async function readCollection(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length>MAX_BYTES)throw Error('Invalid collection size')
  const obj=decode(bytes)
  if(obj?.collection===undefined)return [await unpack(bytes)]
  if(obj.collection!==1||Object.keys(obj).sort().join()!=='collection,entries'||
    !Array.isArray(obj.entries)||obj.entries.length>8)throw Error('Unsupported collection')
  const scenes=[]
  for(const entry of obj.entries)scenes.push(await unpack(encode(entry)))
  check(scenes)
  return scenes
}
export function windowTicks(scene){
  if(scene.version===2)return Number(BigInt(profileFor(scene).loop)>1000000n?1000000n:BigInt(profileFor(scene).loop))
  function gcd(a,b){return b?gcd(b,a%b):a}
  let period=1
  for(const clock of scene.clocks){
    period=period/gcd(period,clock.period)*clock.period
    if(period>1000000)return 1000000
  }
  return period
}
