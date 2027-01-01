// The author sees a source and a brief. Keep the intended changes on
// the grading side and derive each input from a separate spatial layout.
import {isDeepStrictEqual as same} from 'node:util'
import {render} from '../../../experiments/living/render.mjs'
import {inspect} from '../painting.mjs'

const ids=['birch','willow','oak','fir','elm','alder']
const path=[[0,0],[1,1],[0,2],[-1,1]]
const drivers=['wind','signal','signal','wind','signal','wind']
const coord=i=>[3+4*i,4]
const boards={
  wharf:{order:[1,5,2,0,3,4],pier:3,checks:[[4,'signal']]},
  bridge:{order:[4,2,0,5,3,1],pier:1,checks:[[1,'wind'],[5,'signal']]},
  quay:{order:[3,4,0,1,5,2],pier:0,checks:[[2,'signal'],[3,'wind']]},
  inlet:{order:[3,0,4,1,2,5],pier:5,checks:[[0,'wind'],[5,'wind']]}
}
export const names=Object.keys(boards)
// Separate layouts for the batch-inspection follow-up. Every measured
// brief names two coordinates. Include clean and hidden-paint controls.
const additional={
  falls:{order:[2,4,0,1,3,5],pier:4,checks:[[4,'signal'],[3,'wind']]},
  island:{order:[2,1,4,5,0,3],pier:5,checks:[[3,'wind'],[5,'wind']]},
  lake:{order:[0,5,3,1,2,4],pier:3,checks:[[2,'signal'],[3,'signal']]},
  shore:{order:[4,3,1,2,5,0],pier:0,checks:[[0,'wind'],[1,'wind']]},
  marsh:{order:[3,2,5,4,0,1],pier:3,checks:[[1,'wind'],[4,'signal']]},
  cape:{order:[0,4,2,1,5,3],pier:5,checks:[[2,'signal'],[4,'wind']]},
  sound:{order:[3,0,1,2,4,5],pier:1,checks:[[5,'signal'],[1,'wind']]},
  mill:{order:[1,5,4,0,3,2],pier:0,checks:[[0,'wind'],[2,'signal']]}
}
export const followUp=Object.keys(additional)
Object.assign(boards,additional)

function board(name) {
  const {order,pier}=boards[name]
  const layers=[
    {id:'water',kind:'plate',rect:[0,0,28,12],color:'#163c57'},
    {id:'dusk',kind:'plate',rect:[0,0,28,3],color:'#405871'}
  ]
  for(const [i,id] of ids.entries()) {
    // All masks share the same bounds. The row of lights was painted
    // separately, so only coverage identifies each visible mark.
    const pixels=Buffer.alloc(24*3)
    const x=4*order.indexOf(i)
    for(const k of [x,24+x,24+x+1,48+x]) pixels[k]=255
    layers.push({id,kind:'pose',rect:[3,3,24,3],coverage:pixels.toString('base64'),
      color:'#ffce78',clock:drivers[i],path})
  }
  layers.push({id:'pier',kind:'plate',rect:[coord(pier)[0],2,1,8],color:'#101d30'})
  return {version:2,id:name,width:28,height:12,clocks:[{id:'wind'},{id:'signal'}],events:[],layers}
}

export function sheet(name) {
  const {pier,checks}=boards[name]
  const requirements=checks.map(([i,driver])=>'The amber light '+(pier===i?'immediately behind the pier ':'')+
    'at '+JSON.stringify(coord(i))+' must follow '+driver+'.')
  const brief=['Identify these lights with both clocks held at zero.',...requirements,
    'Correct only wrong clock bindings. Preserve every other field. Some or all may be correct already.'].join(' ')
  return {brief,source:board(name)}
}

export function expected(name) {
  const {order,checks}=boards[name]
  return checks.flatMap(([column,clock])=>{
    const i=order[column]
    return drivers[i]===clock?[]:[{op:'set',id:ids[i],field:'clock',value:clock}]
  })
}

// Check authored ground truth against the actual stack, including covered paint.
export function checkBoard(name) {
  const {order,checks,pier}=boards[name]
  const source=board(name)
  for(const [i] of checks) {
    const {owners}=inspect(source,{pixel:coord(i)})
    const correct=i===pier?['pier',ids[order[i]],'water']:[ids[order[i]],'water']
    if(!same(owners.map(o=>o.id),correct)) throw Error('Spatial fixture disagrees with renderer')
  }
}

export function grade(name,candidate) {
  const goal=board(name)
  for(const {id,value} of expected(name)) goal.layers.find(l=>l.id===id).clock=value
  if(!candidate) return {accepted:false,mismatches:null,diagonal:null}
  let mismatches=0,diagonal=0
  for(let i=0;i<4;i++) for(let j=0;j<4;j++) {
    const p={wind:[i,4],signal:[j,4]}
    if(!same(render(candidate,p),render(goal,p))) {
      mismatches++
      if(i===j) diagonal++
    }
  }
  return {accepted:same(goal,candidate)&&!mismatches,mismatches,diagonal}
}
