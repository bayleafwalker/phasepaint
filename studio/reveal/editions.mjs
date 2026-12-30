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

const [dest,old,next,journal]=process.argv.slice(2)
const player=process.env.PLAYER
if(!dest||!player||!!old!==!!next)throw Error('Set PLAYER, then node studio/reveal/editions.mjs NEW.html [OLD.json NEW.json]')
const local=p=>readFileSync(new URL(p,import.meta.url))
const life=n=>local('../../experiments/living/lifeblood/'+n)
const wasm=life('life.wasm')
const temp=mkdtempSync(join(tmpdir(),'reveal-revision-'))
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
const shapes=new Map()
async function compile(input,groups,measure){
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
  if(!groups)return {program,raw:expanded.length,gzip:pack.length}
  measure(program,pack.length,expanded.length)
  const names=drivers.map(d=>d.id)
  const clocks=names.every(id=>/^[a-z][a-z0-9-]{0,47}$/.test(id))?names:undefined
  const wire=await packMedia(pack,{clocks})
  return {anchors:anchors(program,shapes),wire:Buffer.from(wire).toString('base64'),drivers,names:scene.layers.map(l=>l.id),groups}
}
async function measureSequence(inputs){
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
try{
  const inputs=old?[read(old),read(next)]:example()
  const groups=correspondences(...inputs.map(i=>i.scene))
  const editions=[]
  const sequence=journal?await measureSequence(inputs):null
  const mark=sequence?null:isolateMark(...inputs)
  const spans=[],raw=[],gzip=[]
  for(const [i,input] of inputs.entries())editions.push(await compile(input,groups[i],(program,length,bytes)=>{
    if(!mark)return
    const runs=markSpans(program,mark.layer)
    spans.push(runs)
    raw.push(bytes)
    gzip.push(length)
  }))
  if(mark)Object.assign(mark,{...countSpans(...spans),raw,gzip})
  const {scene,drivers:revised}=inputs[1]
  const source={scene,drivers:revised}
  const sourceHash=createHash('sha256').update(JSON.stringify(source)).digest('hex')
  const links=authoredLinks(editions[0].names,editions[1].names,inputs[1].layerLinks)
  const data=JSON.stringify({editions,links,mark,sequence,example:!old,sourceHash,source:old?null:source,wasm:wasm.toString('base64')}).replaceAll('<','\\u003c')
  const html=local('editions.html').toString()
    .replace('MEDIA_MODULE',()=>local('../../sdk/media/index.mjs').toString('base64'))
    .replace('RECORD_MODULE',()=>local('../../sdk/media/record.mjs').toString('base64'))
    .replace('/*READER*/',()=>[life('program.mjs'),life('reveal.mjs'),local('revision.mjs'),local('retime.mjs'),local('impact.mjs')].join('\n'))
    .replace('/*DATA*/',()=>data)
  writeFileSync(dest,html,{flag:'wx'})
  console.log(dest,Buffer.byteLength(html),'bytes')
}finally{rmSync(temp,{recursive:true,force:true})}
