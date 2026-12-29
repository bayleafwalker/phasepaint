// Make a self-contained offline timing desk from a trusted --save-maps directory.
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { openProgram } from '../living/lifeblood/program.mjs'
import { currentEdit } from './current-edit.mjs'

const file = name=>readFileSync(new URL(name,import.meta.url))
const digest = value=>createHash('sha256').update(value).digest('hex')
const swatches=[0x31abd1,0xfeb846,0x9d5ac6,0x64ce7e,0xf46266]
export async function makeDesk(folder,witness) {
  function read(name,limit=8388608) {
    const path=join(folder,name)
    if(statSync(path).size>limit)throw Error('Oversized '+name)
    return readFileSync(path)
  }
  const report=JSON.parse(read('report.json'))
  const pack=read('demo.qfp.gz',33554432+65536)
  const life=file('../living/lifeblood/life.wasm')
  if(digest(pack)!==report.packSHA256)throw Error('Painting digest mismatch')
  const program=await openProgram(life,gunzipSync(pack,{maxOutputLength:33554432}))
  const {width:w,height:h}=program
  const maps=['binding.json','owners.png','hold.png'].map(name=>{
    const data=read(name)
    if(digest(data)!==report.maps?.digests?.[name])throw Error('Restore the original '+name)
    return data
  })
  const binding=JSON.parse(maps[0])
  if(binding.version!==1 || binding.width!==w || binding.height!==h || binding.streams!==program.clockCount
    ||binding.hz!==program.hz)throw Error('Map profile mismatch')
  const {data,info}=await sharp(maps[1],{limitInputPixels:w*h}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  if(info.width!==w||info.height!==h||info.channels!==4)throw Error('Invalid map dimensions')
  const owners=Buffer.alloc(w*h)
  for(let i=0;i<owners.length;i++) {
    const id=swatches.indexOf(data.readUIntBE(4*i,3))
    if(id<0||id>=program.clockCount||data[4*i+3]!==255)throw Error('Unknown current swatch')
    owners[i]=id
  }
  const identity=digest(Buffer.concat([pack,...maps]))
  const edit=currentEdit(program,owners,identity)
  const assets={identity,swatches,bytes:[pack,life,owners,file('../../studio/current/current.wasm')].map(b=>b.toString('base64'))}
  if(witness){
    if(statSync(witness).size>65536)throw Error('Oversized witness')
    const data=JSON.parse(readFileSync(witness))
    const driver=file('../../studio/current/current.wasm')
    if(data.pack!==digest(pack)||data.driver!==digest(driver)||data.capture!==report.captureSHA256||
      !Array.isArray(data.interfaces)||!data.interfaces.length||data.interfaces.length>10)
      throw Error('Witness belongs to another painting or lighting revision')
    const {ink}=(await WebAssembly.instantiate(driver)).instance.exports
    const inside=(n,limit)=>Number.isInteger(n)&&n>=0&&n<limit
    assets.witnesses=data.interfaces.map(({streams,worst})=>{
      const [i,j]=streams.map(n=>n-1)
      const [[x,y],[u,v]]=worst.pixels
      const {slot,source,output}=worst
      const a=y*w+x,b=v*w+u
      if(!inside(i,program.clockCount)||!inside(j,program.clockCount)||i>=j||
        !inside(x,w)||!inside(u,w)||!inside(y,h)||!inside(v,h)||Math.abs(x-u)+Math.abs(y-v)!==1||
        owners[a]!==i||owners[b]!==j||!inside(slot,1024)||!Number.isFinite(source)||source<0||source>255||
        !inside(worst.a,edit.periods[i])||!inside(worst.b,edit.periods[j]))
        throw Error('Invalid edge witness')
      const phases=edit.periods.map((n,k)=>[k===i?worst.a:k===j?worst.b:n-1,n])
      const pixels=program.drawPhases(phases,program.palette.map(c=>ink(c,slot)>>>0))
      const peak=Math.sqrt([0,1,2].reduce((s,c)=>s+(pixels[4*a+c]-pixels[4*b+c])**2,0)/3)
      if(!Number.isFinite(output)||Math.abs(peak-output)>1e-8)throw Error('Edge witness does not reproduce')
      return {a:Math.min(a,b),b:Math.max(a,b),slot,source,peak,phases,streams:[i+1,j+1]}
    }).sort((l,r)=>(r.peak-r.source)-(l.peak-l.source))
  }
  return {program,edit,assets,life}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [folder,output,witness]=process.argv.slice(2)
  if(!folder||!output)throw Error('node current-desk.mjs DIRECTORY OUTPUT.html [WITNESS.json]')
  const {assets}=await makeDesk(folder,witness)
  const html=file('current-desk.html').toString()
    .replace('/*READER*/',()=>file('../living/lifeblood/program.mjs').toString())
    .replace('/*EDIT*/',()=>file('current-edit.mjs').toString())
    .replace('/*SEAMS*/',()=>file('seam.mjs').toString())
    .replace('/*ASSETS*/',()=>JSON.stringify(assets))
  writeFileSync(output,html,{flag:'wx'})
  console.log(output,Buffer.byteLength(html),'bytes')
}
