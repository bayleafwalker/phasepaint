import {briefs} from './briefs.mjs'

export async function checksum(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function readKit(bytes){
  if(bytes.length>1024*1024)throw Error('Study kit exceeds 1 MiB')
  const kit=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(kit?.version!==1||!Array.isArray(kit.tasks)||!kit.tasks.length||kit.tasks.length>briefs.length)
    throw Error('Invalid study kit')
  const seen=new Set()
  for(const t of kit.tasks){
    if(!briefs.some(b=>b.id===t?.id)||seen.has(t.id)||!Array.isArray(t.packs)||t.packs.length!==3||
       t.packs.some(s=>s!==null&&(typeof s!=='string'||s.length>32768||!/^[a-zA-Z0-9+/]+={0,2}$/.test(s))))
      throw Error('Invalid study task')
    seen.add(t.id)
  }
  return {kit,revision:await checksum(bytes)}
}
