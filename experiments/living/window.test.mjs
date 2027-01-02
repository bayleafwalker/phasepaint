// The editor's window onto large scenes, against the reference renderer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {needsWindow,windowPainter,windowOwners,place,placeWhole,placeFirst,placeAround,pixelAt} from './window.mjs'
import {renderValidated} from './render.mjs'
import {owners} from './direction.mjs'
import {glasswater} from './crossing/glasswater.mjs'
import {ferry} from './ferry/scene.mjs'

const phasesOf=(scene,k)=>Object.fromEntries(scene.clocks.map(({id},i)=>[id,[BigInt((k*37+i*11)%97),97n]]))
const huge=(width,height)=>({version:2,id:'huge',width,height,clocks:[{id:'walk'}],events:[],layers:[
  {id:'ground',kind:'plate',rect:[0,0,width,height],color:'#223344'},
  {id:'walker',kind:'pose',clock:'walk',rect:[width-400,height-200,40,60],color:'#ccddee',path:Array.from({length:6},(_,i)=>[i*30,0])}]})

test('a window shows the pixels of the reference renderer',()=>{
  for(const scene of [glasswater(),ferry()]){
    const draw=windowPainter(scene),{width,height}=scene
    const windows=[{x:0,y:0,w:width,h:height,columns:width,rows:height},{x:17,y:9,w:80,h:41,columns:80,rows:41},
      {x:3,y:5,w:101,h:63,columns:33,rows:20}]
    for(let k=0;k<6;k++)for(const solo of [null,scene.layers[k%scene.layers.length].id]){
      const phases=phasesOf(scene,k),whole=renderValidated(scene,phases,solo)
      for(const v of windows){
        const seen=draw(v,phases,solo),want=new Uint8ClampedArray(seen.length)
        for(let row=0;row<v.rows;row++)for(let column=0;column<v.columns;column++){
          const [x,y]=pixelAt(v,column,row),at=4*(y*width+x)
          want.set(whole.subarray(at,at+4),4*(row*v.columns+column))
        }
        assert.deepEqual(seen,want)
      }
      assert.deepEqual(windowOwners(scene,draw,phases,40+k,30),owners(scene,phases,40+k,30))
    }
  }
})
test('windows stay inside the painting at every zoom',()=>{
  for(const [width,height] of [[60000,60000],[200000,900],[300,1048576],[160,80]]){
    const scene=huge(width,height)
    for(const scale of [0,.3,1,7.7,1e9])for(const at of [[0,0],[width/2,height/3],[1e9,1e9],[-5,-5]]){
      const v=place(scene,at,scale)
      assert.ok(v.x>=0&&v.y>=0&&v.w>0&&v.h>0&&v.x+v.w<=width&&v.y+v.h<=height,JSON.stringify(v))
      assert.ok(v.columns>0&&v.columns<=1280&&v.rows>0&&v.rows<=720&&v.columns<=v.w&&v.rows<=v.h)
    }
    const whole=placeWhole(scene)
    assert.ok(whole.whole&&whole.w===width&&whole.h===height)
  }
  assert.ok(placeFirst(huge(60000,60000)).whole)
  const strip=placeFirst(huge(200000,900))
  assert.deepEqual([strip.w,strip.h,strip.columns,strip.rows],[6400,900,1280,180])
})
test('only scenes that cannot be drawn whole get a window',()=>{
  assert.equal(needsWindow(glasswater()),false)
  assert.equal(needsWindow(huge(1920,1080)),false)
  assert.equal(needsWindow(huge(60000,60000)),true)
  assert.equal(needsWindow({...huge(60000,60000),version:1}),false)
  const scene=huge(60000,60000),draw=windowPainter(scene),{rect}=scene.layers[1]
  const v=placeAround(scene,rect),phases={walk:[0n,1n]}
  assert.deepEqual(windowOwners(scene,draw,phases,rect[0]+5,rect[1]+5).map(o=>o.id),['walker','ground'])
  assert.ok(new Set(new Uint32Array(draw(v,phases).buffer)).size===2)
  const many=huge(60000,60000)
  many.layers[0]={...many.layers[0],kind:'pose',clock:'walk',path:Array(2000).fill([0,0])}
  assert.throws(()=>windowPainter(many),/million samples/)
})
