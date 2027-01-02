import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {open} from './core.mjs'
import {openEdition} from './request.mjs'
import {packMedia} from './media/index.mjs'
import {compileProgram,openPaintingFile,remixProgram,unpackPainting,FRAME} from '../experiments/living/lifeblood/painting-file.mjs'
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
  await assert.rejects(open(wire,{life,privateRenderer:true,limits:{maxLinearBytes:18*65536}}),{code:'PP_WORK_LIMIT'})
})
test('damaged and oversized large paintings are refused',async()=>{
  const good=bytes(wide)
  const change=(at,value)=>{const b=good.slice();new DataView(b.buffer).setUint32(4*at,value,true);return b}
  for(const bad of [change(1,(1<<20)+1),change(2,(1<<20)+1),change(1,1999),change(5,65),change(4,0),good.slice(0,-4)])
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

const vectors=JSON.parse(readFileSync(new URL('../assurance/large/vectors.json',import.meta.url)))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const written=mkdtempSync(join(tmpdir(),'large-vectors-'))
execFileSync('python3',[new URL('../assurance/large/vectors.py',import.meta.url).pathname,'write',written])
process.on('exit',()=>rmSync(written,{recursive:true,force:true}))
const file=name=>readFileSync(join(written,name))
const request=(v,clocks)=>({sample:BigInt(v.sample??0),viewport:{x:v.crop[0],y:v.crop[1],width:v.crop[2],height:v.crop[3]},
  outputWidth:v.size[0],outputHeight:v.size[1],
  ...(v.phases?{phases:Object.fromEntries(v.phases.map((p,i)=>[clocks[i],p]))}:{}),
  ...(v.hidden?{hidden:v.hidden.map(i=>clocks[i])}:{})})
const viewOf=v=>({x:v.crop[0],y:v.crop[1],w:v.crop[2],h:v.crop[3],columns:v.size[0],rows:v.size[1],sample:BigInt(v.sample??0),
  phases:v.phases,hidden:(v.hidden??[]).reduce((m,i)=>m|1n<<BigInt(i),0n)})

test('every contract vector matches, compiled, shared and through the SDK',async()=>{
  for(const [name,expected] of Object.entries(vectors.files)){
    const {scene,drivers}=JSON.parse(file(name+'.json'))
    assert.equal(sha(compileProgram(scene,{drivers,hz:vectors.hz})),expected.lfb2,name+' compiled')
    for(const [ext,raw] of [['lfb',file(name+'.lfb')],['lfd',file(name+'.lfd')]]){
      const clocks=['walk','lamp']
      for(const wire of [raw,gzipSync(raw),await packMedia(gzipSync(raw),{clocks})]){
        const opened=await open(wire,{life}),r=await opened.createRenderer()
        const shared=wire[0]===80&&wire[1]===80?null:await openPaintingFile(life,await unpackPainting(new Blob([wire])))
        for(const v of expected.views){
          const q=request(v,opened.info.clocks),label=[name,ext,JSON.stringify(v.crop),v.sample].join()
          assert.equal(sha(r.draw(q)),v.rgba,label)
          assert.deepEqual(r.events(q),v.events,label)
          if(!shared)continue
          assert.equal(sha(shared.view(viewOf(v))),v.rgba,label)
          assert.deepEqual(v.phases?shared.eventsAtPhases(v.phases):shared.events(BigInt(v.sample)),v.events,label)
        }
        opened.close()
      }
    }
  }
})
test('the contract refusals are refused',async()=>{
  for(const {file:name,word,value,why} of vectors.refuse){
    const bad=Buffer.from(file(name+'.lfb'));bad.writeUInt32LE(value>>>0,4*word)
    await assert.rejects(open(bad,{life}),undefined,why)
    await assert.rejects(openPaintingFile(life,bad),undefined,why)
  }
  const packed=file('street.lfd')
  await assert.rejects(openPaintingFile(life,packed.subarray(0,packed.length-4)))
})
test('a canvas too large to draw whole says so, and remixes at every size',async()=>{
  const raw=file('area.lfb'),painting=await openPaintingFile(life,raw)
  assert.ok(painting.width*painting.height>FRAME)
  assert.throws(()=>painting.draw(0),/too large to draw whole.*view\(\)/)
  assert.throws(()=>painting.patch(0),/too large to draw whole/)
  assert.throws(()=>painting.view(),/output pixels/)
  assert.equal(Buffer.compare(remixProgram(raw),raw),0)
  assert.deepEqual(remixProgram(file('area.lfd')),remixProgram(raw))
  const crop={x:painting.width-2000,y:painting.height-1000,w:2000,h:1000}
  const part=await openPaintingFile(life,remixProgram(raw,{crop,speeds:[[1,1],[1,1]]}))
  assert.deepEqual(part.view({sample:5}),painting.view({sample:5,...crop}))
  const inks=painting.palette.map((_,i)=>0xff000000+i)
  const recoloured=await openPaintingFile(life,remixProgram(raw,{inks}))
  assert.deepEqual(recoloured.view({...crop,sample:2}),painting.view({...crop,sample:2,inks}))
})
// Brute force: every patch equals a fresh draw, and changes only reported blocks.
test('patches are partial updates that equal a full draw',async()=>{
  const opened=await open(bytes(wide),{life}),r=await opened.createRenderer()
  const p=await openEdition(bytes(wide),{life,patches:'view',limits:{maxPixels:1<<20}}),retained=await p.createRenderer()
  let partial=0
  for(const [viewport,cols,rows] of [[{x:0,y:0,width:2000,height:760},1000,380],[{x:1700,y:500,width:300,height:260},640,555],
    [{x:0,y:0,width:64,height:48},64,48]]){
    const shown=new Uint32Array(cols*rows)
    for(const q of [{sample:0n},{sample:1n},{sample:1n},{sample:2n},{sample:5n},{sample:7n,hidden:[opened.info.clocks[0]]},{sample:8n},
      {sample:8n,palette:[1,2,3,4,5].map(n=>0xff000000+n)},{sample:9n},{sample:10n}]){
      const request={...q,viewport,outputWidth:cols,outputHeight:rows}
      const result=retained.updateView(request),full=new Uint32Array(Uint8Array.from(r.draw(request)).buffer)
      const drawn=new Uint32Array(result.rgba.buffer)
      assert.deepEqual(drawn,full,JSON.stringify([cols,String(q.sample)]))
      for(let i=0;i<full.length;i++){
        if(result.blocks[Math.floor(Math.floor(i/cols)/8)*result.columns+(i%cols>>3)])shown[i]=drawn[i]
      }
      assert.deepEqual(shown,full,'uploading only the reported blocks is enough')
      if(result.blocks.some(b=>!b))partial++
    }
  }
  assert.ok(partial>10)
  opened.close();p.close()
})
// Brute force on canvases far larger than any frame: look near the moving parts.
test('next change, damage, suspension and work limits hold on huge canvases',async()=>{
  for(const name of ['street','area']){
    const opened=await open(file(name+'.lfb'),{life}),r=await opened.createRenderer(),{width,height}=opened.info
    for(const viewport of [{x:0,y:0,width:64,height:48},{x:width-64,y:height-48,width:64,height:48},
      {x:(width>>1)-20,y:(height>>1)-20,width:80,height:60}]){
      for(let t=0;t<14;t++){
        const q={viewport,sample:BigInt(t)},now=Buffer.from(r.draw(q))
        let change=null
        for(let n=t+1;n<t+80&&change===null;n++)if(!now.equals(Buffer.from(r.draw({viewport,sample:BigInt(n)}))))change=BigInt(n)
        assert.equal(r.nextChange(q,false),change,name+JSON.stringify(viewport)+t)
        const after=Buffer.from(r.draw({viewport,sample:BigInt(t+1)})),box=r.damage(BigInt(t),BigInt(t+1))
        for(let i=0;i<now.length;i+=4){
          if(now.readUInt32LE(i)===after.readUInt32LE(i))continue
          const x=viewport.x+i/4%viewport.width,y=viewport.y+Math.floor(i/4/viewport.width)
          assert.ok(box&&x>=box.x&&x<box.x+box.width&&y>=box.y&&y<box.y+box.height,name+' damage at '+[x,y])
        }
      }
    }
    opened.close()
  }
  const raw=file('area.lfb'),view={viewport:{x:0,y:0,width:64,height:48}}
  const p=await openEdition(raw,{life,privateRenderer:true}),r=await p.createRenderer()
  const before=Buffer.from(r.draw(view))
  assert.ok(r.suspend()>0)
  await r.resume()
  assert.deepEqual(Buffer.from(r.draw(view)),before)
  const work=p.preflight(view)
  assert.ok(work.maxSourceWrites>0&&work.maxSourceWrites<=66000000)
  assert.throws(()=>p.preflight(view,{maxSourceWrites:work.maxSourceWrites-1}),{code:'PP_WORK_LIMIT'})
  p.close()
  await assert.rejects(open(raw,{life,limits:{maxSpans:100}}),{code:'PP_WORK_LIMIT'})
  await assert.rejects(open(raw,{life,limits:{maxSourceWrites:100}}),{code:'PP_WORK_LIMIT'})
  const small=await (await open(raw,{life,limits:{maxPixels:64*48}})).createRenderer()
  assert.throws(()=>small.draw({viewport:view.viewport,outputWidth:65,outputHeight:48}),/Invalid viewport or output/)
})
