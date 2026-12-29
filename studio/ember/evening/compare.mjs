// Alternate order on identical requests to qualify changes to the light pass.
// Give the second module the same exports and control semantics as the first.
import {readFileSync as file} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
const root=resolve(process.argv[2],'site')
const read=name=>file(join(root,name))
const {hearth}=await import(pathToFileURL(join(root,'player.mjs')))
const players=[]
for(const wasm of [file(process.argv[3]),read('coal.wasm')]){
  players.push(await hearth(wasm,read('edition.pt'),read('fuel.fc.gz'),i=>read(i+'.pp')))
}
const times=[0,59,60,249599,249600,287999,288000,341999,342000,395999,396000,648000]
const rows=[[],[]]
for(let i=0;i<60;i++){
  const n=times[i]??(185029*i)%648000
  const opts=i<times.length||i%2?{}:{drop:i*29%101,ember:i*17%101,glow:i*31%101,sparks:i*7%101}
  let first
  for(const k of i%2?[1,0]:[0,1]){
    const t=performance.now()
    const out=players[k].draw(n,opts)
    const duration=performance.now()-t
    if(i>=times.length)rows[k].push(duration)
    const view=Buffer.from(out.buffer,out.byteOffset,out.byteLength)
    if(first)assert(first.equals(view),'Different output at '+n)
    first=view
  }
}
for(const [i,row] of rows.entries()){
  row.sort((a,b)=>a-b)
  console.log({module:i?'current':'prior',seeks:row.length,median:(row[23]+row[24])/2,p95:row[45]})
}
console.log('All 60 full 4K frames matched')
