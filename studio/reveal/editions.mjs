import {archive,replay} from './gestures.mjs'
import {isolateMark,markSpans,countSpans} from './mark.mjs'
import {anchors} from './anchors.mjs'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,openSync,closeSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {prepare,renderValidated} from '../../experiments/living/render.mjs'
import {packMedia} from '../../sdk/media/index.mjs'
import {correspondences,authoredLinks} from './revision.mjs'
import {glasswater,drivers} from '../../experiments/living/crossing/glasswater.mjs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const player=process.env.PLAYER
const local=p=>readFileSync(new URL(p,import.meta.url))
const life=n=>local('../../experiments/living/lifeblood/'+n)
const wasm=life('life.wasm')
function example(){
  const initial={scene:glasswater(),drivers},later=structuredClone(initial)
  later.scene.layers.find(l=>l.id==='egret').id='heron'
  later.scene.layers.find(l=>l.id==='lamp').color='#ffd0a5'
  later.scene.clocks.reverse()
  later.drivers.reverse()
  const flight=later.drivers.find(d=>d.id==='flight')
  flight.seconds=[9,1]
  flight.offset=[1,4]
  return [initial,later]
}
function read(path){
  if(statSync(path).size>1048576)throw Error('Source exceeds 1 MiB')
  return JSON.parse(readFileSync(path,'utf8'))
}
function compiler(temp){
  const shapes=new Map()
  return async function compile(input,{groups,measure,wireOnly=false}={}){
    const {scene,drivers}=input
    prepare(scene)
    assert.deepEqual(drivers.map(d=>d.id),scene.clocks.map(c=>c.id),'Supply drivers in clock order')
    const path=join(temp,'source.json')
    writeFileSync(path,JSON.stringify({scene,drivers}))
    const fd=openSync(path,'r')
    let pack
    try{pack=execFileSync(player,['--compile','144'],{stdio:[fd,'pipe','pipe'],maxBuffer:34000000,timeout:60000})}
    finally{closeSync(fd)}
    const expanded=gunzipSync(pack)
    const program=await openProgram(wasm,expanded)
    assert.equal(program.layers.length,scene.layers.length)
    const ratios=drivers.map(()=>[0,1])
    assert.deepEqual(program.drawPhases(ratios),renderValidated(scene,Object.fromEntries(drivers.map(({id},i)=>[id,ratios[i]]))))
    if(!groups&&!wireOnly)return {program,raw:expanded.length,gzip:pack.length}
    measure?.(program,pack.length,expanded.length)
    const names=drivers.map(d=>d.id)
    const clocks=names.every(id=>/^[a-z][a-z0-9-]{0,47}$/.test(id))?names:undefined
    const wire=await packMedia(pack,{clocks})
    if(wireOnly)return wire
    return {anchors:anchors(program,shapes),wire:Buffer.from(wire).toString('base64'),drivers,names:scene.layers.map(l=>l.id),groups}
  }
}
export async function compileEdition(input){
  if(!player)throw Error('Set PLAYER to the native Blood compiler')
  const temp=mkdtempSync(join(tmpdir(),'reveal-wire-'))
  try{return await compiler(temp)(input,{wireOnly:true})}
  finally{rmSync(temp,{recursive:true,force:true})}
}
async function measureSequence(inputs,journal,compile){
  const {source,gestures,drivers}=archive(journal)
  const {steps,current}=replay(source,gestures)
  assert.deepEqual(inputs[0],{scene:source.scene,drivers:source.drivers},'Wrong starting edition')
  assert.deepEqual(inputs[1],{scene:current.scene,drivers:drivers??source.drivers},'Wrong painted edition')
  let previous=await compile(source)
  let work=previous.raw
  const rows=[],paths={}
  for(const {layer,id,next,cells} of steps){
    const changed=await compile(next)
    work+=changed.raw
    if(work>256*1024**2)throw Error('Gesture review exceeds 256 MiB of compiled versions')
    const spans=countSpans(markSpans(previous.program,layer),markSpans(changed.program,layer))
    paths[layer]??=next.scene.layers[layer].path??[[0,0]]
    rows.push({layer,id,cells,...spans,raw:changed.raw-previous.raw,gzip:changed.gzip-previous.gzip})
    previous=changed
  }
  return {rows,paths,originalGzip:previous.gzip}
}
export async function compareEditions(dest,inputs,journal,exampleMode=false){
  if(!player)throw Error('Set PLAYER to the native Blood compiler')
  const temp=mkdtempSync(join(tmpdir(),'reveal-revision-'))
  const compile=compiler(temp)
  try{
    const groups=correspondences(...inputs.map(i=>i.scene))
    const editions=[]
    const sequence=journal?await measureSequence(inputs,journal,compile):null
    const mark=sequence?null:isolateMark(...inputs)
    const spans=[],raw=[],gzip=[]
    for(const [i,input] of inputs.entries())editions.push(await compile(input,{groups:groups[i],measure(program,length,bytes){
      if(!mark)return
      const runs=markSpans(program,mark.layer)
      spans.push(runs)
      raw.push(bytes)
      gzip.push(length)
    }}))
    if(mark)Object.assign(mark,{...countSpans(...spans),raw,gzip})
    const {scene,drivers:revised}=inputs[1]
    const source={scene,drivers:revised}
    const sourceHash=createHash('sha256').update(JSON.stringify(source)).digest('hex')
    const links=authoredLinks(editions[0].names,editions[1].names,inputs[1].layerLinks)
    const data=JSON.stringify({editions,links,mark,sequence,example:exampleMode,sourceHash,source:exampleMode?source:null,wasm:wasm.toString('base64')}).replaceAll('<','\\u003c')
    const html=local('editions.html').toString()
      .replace('MEDIA_MODULE',()=>local('../../sdk/media/index.mjs').toString('base64'))
      .replace('RECORD_MODULE',()=>local('../../sdk/media/record.mjs').toString('base64'))
      .replace('/*READER*/',()=>[life('program.mjs'),life('reveal.mjs'),local('revision.mjs'),local('retime.mjs'),local('impact.mjs')].join('\n'))
      .replace('/*DATA*/',()=>data)
    writeFileSync(dest,html,{flag:'wx'})
    return editions.map(e=>Buffer.from(e.wire,'base64'))
  }finally{rmSync(temp,{recursive:true,force:true})}

}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [dest,old,next,journal]=process.argv.slice(2)
  if(!dest||!!old!==!!next)throw Error('node studio/reveal/editions.mjs NEW.html [OLD.json NEW.json]')
  await compareEditions(dest,old?[read(old),read(next)]:example(),journal,!old)
  console.log(dest,statSync(dest).size,'bytes')
}
