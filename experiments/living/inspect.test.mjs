// Scene inspection against the shipped programs and the published change report.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {inspector,busiest} from './inspect.mjs'
import {compareTake} from './lifeblood/reveal.mjs'
import {openProgram} from './lifeblood/program.mjs'
import {locationFor} from './library.mjs'
import {beacon} from './beacon.mjs'
import {ferry} from './ferry/scene.mjs'
import {glasswater} from './crossing/glasswater.mjs'

const file=path=>readFileSync(new URL(path,import.meta.url))
const scenes=[JSON.parse(file('scene.json')),beacon(),ferry(),glasswater()]
const report=JSON.parse(file('../applications/change/results.json')).paintings

test('finds the published busiest transition of every built-in painting',async()=>{
  for(const scene of scenes){
    const {maxima:{changed}}=report.find(p=>p.id===scene.id)
    const found=await busiest(inspector(scene),{budget:60000})
    assert.deepEqual([found.tick,found.count,found.complete],[changed.tick,changed.count,true],scene.id)
  }
})
test('a changed pixel names the layers on both sides',async()=>{
  const source=inspector(ferry()),found=await busiest(source,{budget:60000})
  for(const i of [0,700,found.count-1]){
    const {x,y,layers}=found.at(i)
    assert.notEqual(layers[0][0].color,layers[1][0].color)
    assert.ok(x>=0&&x<160&&y>=0&&y<80)
  }
  assert.throws(()=>found.at(found.count),/No changed/)
})
test('layer stacks and take comparisons match the shipped program',async()=>{
  for(const scene of scenes){
    const program=await openProgram(file('lifeblood/life.wasm'),gunzipSync(file(locationFor(scene.id)))),source=inspector(scene)
    assert.deepEqual(source.schedule.map(c=>c.map(Number)),program.schedule.map(c=>[...c].map(Number)))
    for(let k=0;k<400;k++){
      const ratios=scene.clocks.map((_,i)=>[(k*7919+i*104729)%9973,9973]),x=k*31%scene.width,y=k*17%scene.height
      assert.equal(source.stackAtPhases(ratios,x,y),program.stackAtPhases(ratios,x,y))
    }
    const take={clocks:scene.clocks.map(c=>c.id),frames:Array.from({length:40},(_,i)=>[i*50,...scene.clocks.flatMap((_,c)=>[(i*13+c)%40,40])])}
    assert.deepEqual(compareTake(source,12,9,take),compareTake(program,12,9,take))
  }
})
test('a huge scene needs no whole frame, and a short budget says so',async()=>{
  const scene={version:2,id:'huge',width:60000,height:60000,clocks:[{id:'walk'},{id:'lamp'}],events:[],layers:[
    {id:'ground',kind:'plate',rect:[0,0,60000,60000],color:'#223344'},
    {id:'lamp',kind:'pose',clock:'lamp',rect:[100,100,10,10],color:'#ffee88',path:[[0,0],[5,0]]},
    {id:'walker',kind:'pose',clock:'walk',rect:[59000,58000,40,60],color:'#ccddee',path:[[0,0],[30,0],[900,0]]}]}
  const found=await busiest(inspector(scene))
  // Both clocks turn over when the loop restarts, a long way apart.
  assert.deepEqual([found.tick,found.count,found.complete],[0,2*40*60+2*5*10,true])
  assert.deepEqual(found.at(0).layers.map(l=>l[0].id),['ground','lamp'])
  assert.deepEqual(found.at(found.count-1).layers.map(l=>l[0].id),['walker','ground'])
  await assert.rejects(busiest(inspector({...scene,clocks:[],layers:[scene.layers[0]]})),/Nothing/)
  const quick=await busiest(inspector(ferry()),{budget:0})
  assert.ok(!quick.complete&&quick.count>0)
})
