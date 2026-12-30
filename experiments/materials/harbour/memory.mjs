// Supplementary Node estimate. This excludes the JS heap, Canvas and display surfaces.
import {readFileSync} from 'node:fs'
import {openHarbour} from './harbour.mjs'

const name=process.argv[2] ?? 'talvisatama'
if (!global.gc) throw Error('Run node --expose-gc memory.mjs [painting]')
globalThis.fetch=async url=>new Response(readFileSync(url))
async function retained() {
  for (let i=0; i<5; i++) {
    global.gc()
    await new Promise(resolve=>setImmediate(resolve))
  }
  return process.memoryUsage().arrayBuffers
}
await crypto.subtle.digest('SHA-256',new Uint8Array(1))
await new Response('warmup').arrayBuffer()
const start=await retained()
let room=await openHarbour(name)
const open=await retained()
const time=name==='talvisatama' ? 138000 : 690000
for (let i=0; i<64; i++) room.draw(time+i*42,room.branches[i%2])
const drawn=await retained()
const pixel=room.draw(time)[0]
room=null
const closed=await retained()
console.log(JSON.stringify({name,pixel,open:open-start,drawn:drawn-start,released:closed-start}))
