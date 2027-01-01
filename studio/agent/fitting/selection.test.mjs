import test from 'node:test'
import assert from 'node:assert/strict'
import {fitTranslation} from './translation.mjs'
import {render} from '../../../experiments/living/render.mjs'

const width=8,height=4
const source={version:2,id:'post',width,height,events:[],clocks:[{id:'wind'},{id:'tide'}],layers:[
  {id:'field',kind:'plate',rect:[0,0,width,height],color:'#19283b'},
  {id:'sign',kind:'plate',rect:[4,1,1,1],color:'#552211'}
]}
const offsets=[[0,0],[1,0],[2,-1]]
const pose={clock:'wind',kind:'pose',path:offsets}
const scene={...source,layers:[...source.layers,
  {...pose,id:'kite',color:'#ffddbb',rect:[2,1,1,2]},
  {...pose,id:'tail',color:'#552211',rect:[3,1,1,1]}
]}
function frame(wind,tide=wind) {
  const phases={wind:[wind,3],tide:[tide,3]}
  const rgb=src=>Buffer.from(render(src,phases)).filter((_,i)=>i%4!==3)
  return {phases,rgb:rgb(scene),background:rgb(source)}
}
const mask=Buffer.from([255,255,255,0]).toString('base64')
const observations=[frame(1),frame(2),frame(0)]
const fit=(rows,selection={rect:[3,1,2,2],coverage:mask})=>fitTranslation({
  id:'kite',width,height,slots:3,clocks:['wind','tide'],observations:rows,selection
})

test('one marked sample carries a hidden ink, even when the first sample is not slot zero',()=>{
  assert.deepEqual(fit(observations),{status:'ambiguous',candidates:['wind','tide'],
    next:{wind:[2,3],tide:[1,3]}})
  const matched=fit([...observations,frame(2,1)])
  assert.equal(matched.status,'fit')
  assert.equal(matched.layers.length,2)
  const recovered={...source,layers:[...source.layers,...matched.layers]}
  for(let i=0;i<3;i++) for(let j=0;j<3;j++) {
    const {phases}=frame(i,j)
    assert.deepEqual(render(recovered,phases),render(scene,phases))
  }
})

test('a changing stencil, unmarked edits or invalid first mask prevent a fit',()=>{
  const other=frame(0,2)
  other.rgb.set([120,74,20],0)
  assert.equal(fit([...observations,other]).reason,'unexpected-ink')
  other.rgb.set([255,221,187],0)
  assert.equal(fit([...observations,other]).reason,'no-exact-position')
  const none=frame(0,1)
  none.rgb=none.background
  assert.equal(fit([...observations,none]).reason,'no-visible-ink')
  for(const selection of [{rect:[0,0,9,1]},{rect:[0,0,1,1],extra:true},{rect:[0,0,1,1],coverage:'AQ=='}])
    assert.throws(()=>fit(observations,selection),/fit|coverage|first-frame/)
})

test('two positions concealed by matching neighbours are reported as ambiguous',()=>{
  function row(i,fg,bg) {
    const pixels=a=>Buffer.from(a.flatMap(v=>[v,0,0]))
    return {phases:{x:[i,2]},rgb:pixels(fg),background:pixels(bg)}
  }
  const result=fitTranslation({width:4,height:1,id:'pair',clocks:['x'],slots:2,selection:{rect:[0,0,2,1]},
    observations:[row(0,[5,5,0,0],[0,0,0,0]),row(1,[0,5,5,5],[0,5,0,5])]})
  assert.equal(result.reason,'ambiguous-position')
})
