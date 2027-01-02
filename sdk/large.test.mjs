import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {open} from './core.mjs'
import {openEdition} from './request.mjs'
import {packMedia} from './media/index.mjs'
import {compileProgram} from '../experiments/living/lifeblood/painting-file.mjs'
import {render} from '../experiments/living/render.mjs'
import {sample} from '../experiments/living/drivers.mjs'

const life=readFileSync(new URL('../experiments/living/lifeblood/life.wasm',import.meta.url))
const drivers=[{id:'walk',seconds:[1,1],offset:[0,1]},{id:'blink',seconds:[3,2],offset:[1,4]}]
const painting=(width,height)=>({version:2,id:'big',width,height,clocks:[{id:'walk'},{id:'blink'}],
  events:[{id:'lit',clock:'blink',start:[1,4],end:[3,4]}],layers:[
    {kind:'plate',id:'sky',rect:[0,0,width,height],color:'#102030'},
    {kind:'pose',id:'walker',clock:'walk',rect:[0,0,90,60],color:'#f0c060',
      path:Array.from({length:6},(_,i)=>[Math.floor(i*(width-90)/5),Math.floor(i*(height-60)/5)])},
    {kind:'pose',id:'lamp',clock:'blink',rect:[0,0,7,5],color:'#40d0ff',
      path:[[width-9,height-7],[width-30,3],[width-30,3]]},
    {kind:'plate',id:'post',rect:[3,2,11,height-4],color:'#802040'}]})
const hz=12,wide=painting(2000,760),tall=painting(700,1500)
const bytes=scene=>compileProgram(scene,{drivers,hz})
// Portable pixel-centre sampling of an already correct full frame.
function view(frame,width,{x,y,width:w,height:h},cols,rows){
  const src=new Uint32Array(Uint8Array.from(frame).buffer),out=new Uint32Array(cols*rows)
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++)
    out[j*cols+i]=src[(y+Math.floor((2*j+1)*h/(2*rows)))*width+x+Math.floor((2*i+1)*w/(2*cols))]
  return Buffer.from(out.buffer)
}
const same=(a,b,message)=>assert.ok(Buffer.compare(Buffer.from(a.buffer,a.byteOffset,a.byteLength),Buffer.from(b))===0,message)

test('large canvases match the reference renderer at every view',async()=>{
  for(const scene of [wide,tall]){
    const opened=await open(gzipSync(bytes(scene)),{life}),{info}=opened
    assert.deepEqual([info.format,info.profile,info.width,info.height,info.hz],['LFB2','layers',scene.width,scene.height,hz])
    const r=await opened.createRenderer()
    for(const t of [0,1,5,11,17,(1n<<64n)-1n]){
      const full=render(scene,sample(scene,t,drivers,hz))
      same(r.draw({sample:t}),full,'frame '+t)
      for(const [viewport,cols,rows] of [[{x:0,y:0,width:scene.width,height:scene.height},320,200],
        [{x:5,y:9,width:333,height:211},97,301],[{x:scene.width-40,y:0,width:40,height:30},40,30]])
        same(r.draw({sample:t,viewport,outputWidth:cols,outputHeight:rows}),view(full,scene.width,viewport,cols,rows),'view '+t)
    }
    opened.close()
  }
})
test('phases, hidden clocks, colours and events work on a large canvas',async()=>{
  const opened=await open(bytes(wide),{life}),r=await opened.createRenderer()
  const phases={walk:[3,6],blink:[1,2]}
  const names=opened.info.clocks
  const held=Object.fromEntries(names.map((name,i)=>[name,Object.values(phases)[i]]))
  const wanted=render(wide,{walk:[3n,6n],blink:[1n,2n]})
  same(r.draw({phases:held}),wanted)
  assert.deepEqual(r.events({phases:held}),['lit'])
  const still={...wide,layers:wide.layers.filter(l=>l.clock!=='walk')}
  same(r.draw({phases:held,hidden:[names[0]]}),render(still,{walk:[3n,6n],blink:[1n,2n]}))
  const p=[0xff000001,0xff000002,0xff000003,0xff000004,0xff000005]
  const inks=new Set(new Uint32Array(Uint8Array.from(r.draw({phases:held,palette:p})).buffer))
  assert.deepEqual([...inks].sort(),[0xff000002,0xff000003,0xff000004,0xff000005])
  await assert.rejects(open(bytes(wide),{life,ground:new Uint8Array(16)}),/Ground requires/)
})
test('the next change is the first sample that looks different',async()=>{
  const opened=await open(bytes(wide),{life}),r=await opened.createRenderer()
  for(const q of [{},{viewport:{x:1900,y:700,width:100,height:60}},{viewport:{x:0,y:0,width:2000,height:760},outputWidth:25,outputHeight:10}]){
    for(const t of [0,3,7,13]){
      const now=Buffer.from(r.draw({...q,sample:t}))
      let change=null
      for(let n=t+1;n<t+40&&change===null;n++)if(Buffer.compare(now,Buffer.from(r.draw({...q,sample:n}))))change=BigInt(n)
      assert.equal(r.nextChange({...q,sample:t},false),change,JSON.stringify([q,t]))
    }
  }
})
test('patch hosts, suspended views, packages and requests accept large canvases',async()=>{
  const wire=await packMedia(gzipSync(bytes(wide)),{title:'Big',clocks:['walk','blink']})
  const edition=await openEdition(wire,{life,patches:'auto',limits:{maxPixels:2000*760},privateRenderer:true})
  const r=await edition.createRenderer()
  const record=edition.save({sample:5n,outputWidth:2000,outputHeight:760}),q=edition.restore(record)
  const full=render(wide,sample(wide,5,drivers,hz))
  const patch=r.patch(q)
  assert.deepEqual([patch.width,patch.height],[2000,760])
  same(patch.rgba,full)
  assert.ok(edition.preflightPlayback(q).maxSourceWrites>=2000*760)
  assert.ok(r.suspend()>0)
  assert.ok(r.suspended)
  await r.resume()
  same(r.draw(q),full)
  const high=await openEdition(bytes(tall),{life})
  assert.equal(high.restore(high.save({sample:1n})).outputHeight,1500)
  await assert.rejects(open(wire,{life,privateRenderer:true,limits:{maxLinearBytes:3*1048576}}),{code:'PP_WORK_LIMIT'})
})
test('damaged and oversized large paintings are refused',async()=>{
  const good=bytes(wide)
  const change=(at,value)=>{const b=good.slice();new DataView(b.buffer).setUint32(4*at,value,true);return b}
  for(const bad of [change(1,4097),change(2,4096*4),change(1,1999),change(5,65),change(4,0),good.slice(0,-4)])
    await assert.rejects(open(bad,{life}))
})
test('the independent Python reader agrees',()=>{
  const dir=mkdtempSync(join(tmpdir(),'large-'))
  try{
    for(const scene of [wide,tall]){
      const file=join(dir,'p.gz')
      writeFileSync(file,gzipSync(bytes(scene)))
      for(const t of [0,7]){
        const out=execFileSync('python3',[new URL('independent/lfb1.py',import.meta.url).pathname,file,'--sample',t],{maxBuffer:1<<26})
        same(out,render(scene,sample(scene,t,drivers,hz)))
      }
    }
  }finally{rmSync(dir,{recursive:true})}
})
