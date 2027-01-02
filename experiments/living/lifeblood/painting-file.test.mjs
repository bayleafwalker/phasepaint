import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {compileProgram,openPaintingFile,remixProgram,unpackPainting,gzipPainting,magicOf,LFB1,LFB2} from './painting-file.mjs'
import {renderValidated} from '../render.mjs'
import {driversFor,activeEvents} from '../drivers.mjs'
import {phasesAt} from '../phases.mjs'
import {ferry} from '../ferry/scene.mjs'
import {glasswater} from '../crossing/glasswater.mjs'
import {beacon} from '../beacon.mjs'

const wasm=readFileSync(new URL('life.wasm',import.meta.url))
const reed=JSON.parse(readFileSync(new URL('../scene.json',import.meta.url)))
const hash=(a,b)=>Buffer.compare(Buffer.from(a.buffer,a.byteOffset,a.length),Buffer.from(b.buffer,b.byteOffset,b.length))
function canvas(width,height){
  const w=Math.min(width,40),h=Math.min(height,60)
  return {version:2,id:'canvas',width,height,clocks:[{id:'walk'},{id:'tide'}],
    events:[{id:'start',clock:'walk',start:[7,8],end:[1,8]}],layers:[
      {id:'ground',kind:'plate',rect:[0,0,width,height],color:'#223344'},
      {id:'walker',kind:'pose',clock:'walk',rect:[0,0,w-9,h-9],color:'#ccddee',
        path:Array.from({length:8},(_,i)=>[Math.floor((width-w+9)*i/7),Math.floor((height-h+9)*i/7)])},
      {id:'foam',kind:'ripple',clock:'tide',rect:[0,height-12,width,12],color:'#ffffff',seed:9,poses:5}]}
}
const drivers=[{id:'walk',seconds:[2,1],offset:[0,1]},{id:'tide',seconds:[5,4],offset:[1,5]}]

test('the browser compiler writes the native compiler\'s bytes',{skip:!process.env.PLAYER},()=>{
  for(const [scene,clocks,hz] of [[ferry(),,144],[glasswater(),,144],[beacon(),,60],[reed,,12],
    [canvas(96,90),drivers,12],[canvas(1720,720),drivers,60],[canvas(900,960),drivers,144],[canvas(2560,1440),drivers,12]]){
    const input=JSON.stringify(clocks?{scene,drivers:clocks}:scene)
    const run=spawnSync(process.env.PLAYER,['--compile',String(hz)],{input,maxBuffer:1<<26})
    assert.equal(run.status,0,run.stderr?.toString())
    const expected=gunzipSync(run.stdout),actual=compileProgram(scene,{drivers:clocks,hz})
    assert.equal(hash(actual,expected),0,scene.id+' '+scene.width)
  }
})

test('every canvas shape opens and draws the scene\'s own pixels and events',async()=>{
  for(const [width,height,magic] of [[96,90,LFB1],[900,960,LFB2],[1080,1920,LFB2],[1920,1080,LFB2]]){
    const scene=canvas(width,height),bytes=compileProgram(scene,{drivers,hz:12})
    assert.equal(magicOf(bytes),magic)
    const painting=await openPaintingFile(wasm,await unpackPainting(new Blob([await gzipPainting(bytes)])))
    assert.deepEqual([painting.width,painting.height,painting.hz],[width,height,12])
    for(const t of [0,1,7,29,2**40]){
      const phases=phasesAt(drivers,t,12)
      assert.equal(hash(painting.draw(t),renderValidated(scene,phases)),0,width+' at '+t)
      assert.deepEqual(painting.events(t),activeEvents(scene,phases))
    }
    const inks=[...painting.palette];inks[1]=0xff0000ff
    assert.deepEqual([...painting.drawPhases(painting.phasesAt(0),inks).subarray(4*(width-1),4*width)],[255,0,0,255])
    assert.equal(hash(painting.draw(0),renderValidated(scene,phasesAt(drivers,0,12))),0,'inks last one draw')
  }
})

test('damaged large paintings are refused',async()=>{
  const good=compileProgram(canvas(900,960),{drivers,hz:12})
  const layer=8+6+54
  for(const [word,value] of [[1,0],[1,(1<<20)+1],[2,(1<<20)+1],[2,5000000],[5,65],[7,0],[8+1,0xffffffff],[layer,0],[layer+2,0],[layer+3,0],[layer+5,901],[layer+6,0]]){
    const bad=good.slice()
    new DataView(bad.buffer).setUint32(4*word,value,true)
    if(hash(bad,good)===0)continue
    await assert.rejects(openPaintingFile(wasm,bad),undefined,'word '+word+' = '+value)
  }
  await assert.rejects(openPaintingFile(wasm,good.slice(0,-8)),/damaged/)
  await assert.rejects(openPaintingFile(wasm,new TextEncoder().encode('{"version":2}')),/editable scene/)
  await assert.rejects(openPaintingFile(wasm,new Uint8Array([81,70,80,49])),/older palette painting/)
  await assert.rejects(openPaintingFile(wasm,new Uint8Array(8)),/not a Phasepaint painting/)
  await assert.rejects(unpackPainting(new Blob([new Uint8Array([31,139,8,0,1])])),/damaged/)
})

test('a remix crops, recolours and retimes without changing paint order',async()=>{
  for(const scene of [ferry(),canvas(900,960)]){
    const bytes=compileProgram(scene,{drivers:scene.id==='canvas'?drivers:driversFor(scene),hz:12})
    const whole=await openPaintingFile(wasm,bytes)
    assert.equal(hash(remixProgram(bytes),bytes),0,'no change keeps the bytes')
    const crop={x:7,y:3,w:Math.floor(scene.height/2),h:scene.height-5}
    const part=await openPaintingFile(wasm,remixProgram(bytes,{crop}))
    for(const t of [0,5,31]){
      const a=whole.draw(t).slice(),b=part.draw(t)
      for(let y=0;y<crop.h;y+=7){
        const from=4*((y+crop.y)*whole.width+crop.x)
        assert.equal(hash(b.subarray(4*y*crop.w,4*(y+1)*crop.w),a.subarray(from,from+4*crop.w)),0)
      }
    }
    const speeds=whole.schedule.map((_,i)=>[[2,1],[1,3],[0,1]][i%3])
    const timed=await openPaintingFile(wasm,remixProgram(bytes,{speeds}))
    const turn=([n,d])=>n/d
    timed.phasesAt(6).forEach((p,i)=>{
      const at=[12,2,0][i%3]
      assert.ok(Math.abs(turn(p)-turn(whole.phasesAt(at)[i]))<1e-9,'clock '+i)
    })
  }
  assert.throws(()=>remixProgram(compileProgram(ferry()),{crop:{x:0,y:0,w:9999,h:1}}),/inside the painting/)
})

test('view draws any rectangle into any grid, at every painting size',async()=>{
  for(const [width,height] of [[96,90],[2000,760]]){
    const painting=await openPaintingFile(wasm,compileProgram(canvas(width,height),{drivers,hz:12}))
    for(const [x,y,w,h,columns,rows,sample] of [[0,0,width,height,31,17,0],[5,9,40,30,111,77,7],[width-64,height-36,64,36,64,36,29]]){
      const full=new Uint32Array(Uint8Array.from(painting.draw(sample)).buffer)
      const seen=new Uint32Array(painting.view({x,y,w,h,columns,rows,sample}).buffer)
      for(let j=0;j<rows;j++)for(let i=0;i<columns;i++)
        assert.equal(seen[j*columns+i],full[(y+Math.floor((2*j+1)*h/(2*rows)))*width+x+Math.floor((2*i+1)*w/(2*columns))])
    }
    assert.throws(()=>painting.view({x:1,w:width}),/inside the painting/)
    const inks=painting.palette.map(()=>0xff010203),hidden=1n
    assert.equal(painting.view({columns:1,rows:1,inks,hidden})[0],3)
  }
})
