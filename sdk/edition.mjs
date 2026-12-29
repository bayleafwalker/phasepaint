// Compiler-side edition for the North Mole example. Keep the sky, masonry,
// moving water and event clock. Hold the remaining actors at their first pose.
import {gunzipSync,gzipSync} from 'node:zlib'
export function basicMole(input){
  const words=new Uint32Array(new Uint8Array(gunzipSync(input)).buffer)
  if(words[0]!==0x3142464c||words[4]!==2)throw Error('Expected the North Mole LFB1 fixture')
  let at=8+3*words[4]+54*words[6]
  const out=Array.from(words.subarray(0,at))
  for(let layer=0;layer<words[5];layer++){
    const [ink,clock,poses]=words.subarray(at,at+3)
    const n=clock===0?1:poses
    out.push(ink,clock,n)
    const delta=out.length+n+1-words[at+3]
    for(let i=0;i<=n;i++)out.push(words[at+3+i]+delta)
    for(let j=words[at+3];j<words[at+3+n];j++)out.push(words[j])
    at=words[at+3+poses]
  }
  return gzipSync(new Uint8Array(Uint32Array.from(out).buffer),{level:9})
}
