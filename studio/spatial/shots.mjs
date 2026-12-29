// One shot is a closed sequence of holds or moves. Time is elapsed integer
// milliseconds. No integration step or previous pose participates in a seek.
export const shotLimit=512
export const holdLimit=100_000_000_000
const valid=(value,lo,hi)=>Number.isSafeInteger(value)&&value>=lo&&value<=hi
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))
const version='phasepaint.camera-shot/1'
export function timeline(keys,spec){
  if(!Array.isArray(keys)||!keys.length||keys.length>shotLimit)throw Error('Use 1–512 keys')
  const starts=[]
  let total=0
  for(const k of keys){
    if(!exact(k,['slot','t','x','y','zoom','ms','curve','time'])||
       !valid(k.slot,0,spec.cameras.length-1)||!valid(k.t,0,spec.frames-1)||
       !valid(k.x,0,spec.width-1)||!valid(k.y,0,spec.height-1)||!valid(k.zoom,1,8)||
       !valid(k.ms,1,holdLimit)||!['hold','linear','ease'].includes(k.curve)||
       !['hold','run','reverse','toNext'].includes(k.time))
      throw Error('Invalid camera key '+(starts.length+1))
    starts.push(total)
    total+=k.ms
  }
  return {keys,starts,total}
}
export function shotAt(line,ms,spec){
  if(typeof ms==='string'&&/^[0-9]{1,48}$/.test(ms))ms=BigInt(ms)
  if(typeof ms!=='bigint'&&!Number.isSafeInteger(ms)||ms<0)
    throw Error('Seek in whole, nonnegative milliseconds')
  const {keys,starts,total}=line
  const at=Number(BigInt(ms)%BigInt(total))
  let i=0,hi=starts.length
  while(i+1<hi){
    const mid=(i+hi)>>1
    if(starts[mid]<=at)i=mid
    else hi=mid
  }
  const a=keys[i],b=keys[(i+1)%keys.length],u=BigInt(at-starts[i]),d=BigInt(a.ms)
  const [num,den]=a.curve==='ease'?[u*u*(3n*d-2n*u),d*d*d]:
    a.curve==='hold'?[0n,1n]:[u,d]
  // Round the absolute position, keeping a stable tie on reversed moves.
  const blend=k=>Number((2n*(BigInt(a[k])*(den-num)+BigInt(b[k])*num)+den)/(2n*den))
  const n=spec.frames
  const steps=a.time==='toNext'?Number((BigInt((b.t-a.t+n)%n)*u)/d):
    a.time==='hold'?0:(a.time==='run'?1:-1)*Number((u*BigInt(spec.hz)/1000n)%BigInt(n))
  return {i,at,slot:blend('slot'),t:(a.t+steps+n)%n,zoom:blend('zoom'),x:blend('x'),y:blend('y')}
}
function profile(spec){
  return [spec.pack,spec.width,spec.height,spec.frames,spec.hz,spec.stride,spec.weather,spec.cameras]
}
async function checksum(body){
  const bytes=new TextEncoder().encode(JSON.stringify(body))
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('')
}
export async function serializeShot(line,at,spec){
  const body={version,profile:profile(spec),keys:line.keys,at}
  return JSON.stringify({...body,sha256:await checksum(body)})
}
export async function readShot(text,spec){
  if(typeof text!=='string'||text.length>128*1024)throw Error('Shot exceeds 128 KiB')
  const data=JSON.parse(text)
  if(!exact(data,['version','profile','keys','at','sha256'])||data.version!==version)
    throw Error('Expected a Phasepaint camera shot')
  const {sha256,...body}=data
  if(JSON.stringify(body.profile)!==JSON.stringify(profile(spec)))throw Error('Open the matching camera export')
  const line=timeline(body.keys,spec)
  if(!valid(body.at,0,line.total-1))throw Error('Playhead outside shot')
  if(sha256!==await checksum(body))throw Error('Damaged shot')
  return {line,at:body.at}
}
