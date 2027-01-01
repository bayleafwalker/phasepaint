import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {open} from './core.mjs'
import {packMedia} from './media/index.mjs'

const file=name=>readFileSync(new URL('../experiments/living/lifeblood/'+name,import.meta.url))
const life=file('life.wasm')
const input=await packMedia(file('programs/north-mole.qfp.gz'),{clocks:['turn','swell']})
test('independent instances, caller storage and exact event edges',async()=>{
  const scene=await open(input,{life})
  const rs=await Promise.all(Array.from({length:16},()=>scene.createRenderer()))
  const target=new Uint8Array(18432)
  const first=rs[0].draw({},target)
  assert.equal(first,target)
  const copy=target.slice()
  const borrowed=rs[0].draw({sample:1n})
  assert.throws(()=>rs[0].draw({sample:5n},borrowed),/caller-owned/)
  for(const [i,r] of rs.entries()){
    r.draw({sample:BigInt(i+1)*121n})
    assert.deepEqual(r.events({phases:{turn:[2,5]}}),['passing-light'])
    assert.deepEqual(r.events({phases:{turn:[5,12]}}),[])
    assert.throws(()=>r.draw({phases:{imaginary:[1,1]}}))
    assert.deepEqual(new Uint8Array(r.draw()),copy)
  }
  assert.deepEqual(target,copy)
  scene.close()
  await assert.rejects(scene.createRenderer())
  for(const r of rs){r.close();assert.throws(()=>r.draw())}
})
test('conservative spatial and temporal wakeups',async()=>{
  const scene=await open(input,{life}),r=await scene.createRenderer()
  assert.equal(r.nextChange({hidden:['turn','swell']}),288n)
  assert.equal(r.nextChange({hidden:['turn','swell']},false),null)
  const sky={viewport:{x:0,y:0,width:16,height:6}}
  assert.equal(r.nextChange(sky,false),null)
  const pier={viewport:{x:58,y:26,width:6,height:5}}
  assert.equal(r.nextChange(pier,false),null)
  const pole={viewport:{...pier.viewport,x:57}}
  const spot={viewport:{x:24,y:30,width:1,height:1}}
  assert.equal(r.nextChange(pole,false),null)
  assert.equal(r.nextChange(spot,false),48n)
  assert.equal(r.nextChange(spot),48n)
  assert.equal(r.nextChange({...spot,hidden:['swell']},false),null)
  // Reuse the same source rectangle with different sampling lattices.
  const led={outputWidth:8,outputHeight:4},dot={outputWidth:1,outputHeight:1}
  assert.equal(r.nextChange(led,false),72n)
  assert.equal(r.nextChange(dot,false),null)
  assert.equal(r.nextChange(dot),288n)
  assert.equal(r.nextChange(led,false),72n)
  assert.equal(r.nextChange({},false),12n)
  assert(r.nextChange(sky)>0n)
  assert.equal(r.nextChange({phases:{turn:[0,1],swell:[0,1]}}),null)
  assert.equal(r.nextChange({sample:2n**64n-1n}),null)
  const counts=new Map([[sky,1],[pier,1],[spot,31],[pole,1],[led,75],[dot,1]])
  for(const view of [sky,pier,spot,pole,led,dot,{},{viewport:{x:29,y:30,width:12,height:8}}]){
    let wake=0n,held,draws=0
    for(let sample=0n;sample<2880n;sample++){
      const request={...view,sample}
      const pixels=r.draw(request)
      if(sample===wake){
        draws++
        held=pixels.slice()
        wake=r.nextChange(request,false)
      }else assert.deepEqual(pixels,held)
    }
    if(counts.has(view))assert.equal(draws,counts.get(view))
  }
})
test('preflight work bounds and narrow target limits',async()=>{
  const {cost}= (await open(input,{life})).info
  console.log('North Mole',cost)
  assert.deepEqual([cost.maxSpans,cost.maxSourceWrites,cost.maxWakeEdges,cost.maxWakeSpans],[259,14615,130,704])
  for(const key of ['maxSpans','maxSourceWrites','maxWakeEdges','maxWakeSpans']){
    for(const n of [null,-1,Infinity,1.5])await assert.rejects(open(input,{life,limits:{[key]:n}}),/budget/)
    await assert.rejects(open(input,{life,limits:{[key]:cost[key]-1}}),/budget/)
    await open(input,{life,limits:{[key]:cost[key]}})
  }
  const r=await (await open(input,{life,limits:{maxPixels:1024}})).createRenderer()
  assert.throws(()=>r.draw())
  const q={outputWidth:32,outputHeight:32}
  assert.equal(r.draw(q).length,4096)
  assert.throws(()=>r.draw(q,new Uint8Array(4095)))
  assert.throws(()=>r.draw({...q,viewport:{x:1,y:0,width:96,height:48}}))
})
test('damage covers erased and newly painted spans on arbitrary seeks',async()=>{
  const r=await (await open(input,{life})).createRenderer()
  let prev=0n
  const retained=r.draw({sample:prev}).slice()
  assert.equal(r.damage(0,0),null)
  assert.throws(()=>r.damage(-1,0))
  for(const sample of [120n,144n,88n,3n,2n**64n-1n,0n]){
    const rect=r.damage(prev,sample)
    const full=r.draw({sample})
    if(rect){
      const {x,y,width,height}=rect
      for(let j=y;j<y+height;j++){
        const a=4*(96*j+x)
        retained.set(full.subarray(a,a+4*width),a)
      }
    }
    assert.deepEqual(retained,full)
    prev=sample
  }
})
test('retained opaque background survives arbitrary seeks and ink collisions',async()=>{
  const ink=0xff030201, base=0xff112233
  // Background and ink deliberately have exactly the same RGB.
  const sceneBytes=new Uint8Array(new Uint32Array([0x3142464c,3,1,60,1,1,0,ink,
    2,1,0,ink,0,2,17,19,21,0,1,2,3]).buffer)
  const ground=new Uint8Array(new Uint32Array([base,base,base]).buffer)
  const scene=await open(sceneBytes,{life,ground})
  ground.fill(0)
  const r=await scene.createRenderer()
  const check=(r,q,expected)=>assert.deepEqual([...new Uint32Array(r.draw(q).buffer)],expected)
  check(r,{},[ink,base,base])
  check(r,{sample:2n**64n-1n},[base,base,ink])
  check(r,{phases:{'clock-0':[0,1]}},[ink,base,base])
  check(await scene.createRenderer(),{},[ink,base,base])
  check(await (await open(sceneBytes,{life})).createRenderer(),{},[ink,ink,ink])
  await assert.rejects(open(sceneBytes,{life,ground}),/opaque/)
  await assert.rejects(open(sceneBytes,{life,ground:ground.slice(4)}),/size/)
})

test('clock visibility and ground belong to one renderer, never to its siblings',async()=>{
  const ink=0xff030201, base=0xff112233
  const bytes=new Uint8Array(new Uint32Array([0x3142464c,3,1,60,1,1,0,ink,2,1,0,ink,0,2,17,19,21,0,1,2,3]).buffer)
  const ground=new Uint8Array(new Uint32Array([base,base,base]).buffer)
  const scene=await open(await packMedia(bytes,{clocks:['rain']}),{life,ground})
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  const pixels=(r,request)=>Array.from(new Uint32Array(r.draw(request).buffer))
  assert.deepEqual(pixels(a,{hidden:['rain']}),[base,base,base])
  assert.deepEqual(pixels(a,{sample:1}),[base,base,ink])
  assert.throws(()=>a.draw({hidden:['snow']}))
  assert.throws(()=>a.setGround(new Uint8Array(12)))
  ground[0]=42
  a.setGround(ground)
  ground[0]=0
  assert.deepEqual(pixels(a,{phases:{rain:[1,2]},hidden:['rain']}),[0xff11222a,base,base])
  assert.deepEqual(pixels(b,{sample:1}),[base,base,ink])
})

test('retained clock edits preserve occlusion and do not wake for hidden motion',async()=>{
  const ground=new Uint8Array(18432).fill(255)
  const scene=await open(input,{life,ground,patches:true})
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  function check(req){
    const patch=a.patch(req)
    assert.deepEqual(patch.rgba,b.draw(req))
    return patch.blocks
  }
  const hidden=['turn','swell']
  check({sample:1})
  check({sample:1,hidden})
  assert(!check({sample:157,hidden}).some(Boolean))
  const edit={x:93,y:45,width:3,height:3}
  const ink=new Uint8Array(36).fill(255)
  ink[0]=42
  a.updateGround(edit,ink)
  ground[4*(96*45+93)]=42
  b.setGround(ground)
  ink[0]=45
  ink[35]=0
  assert.throws(()=>a.updateGround(edit,ink))
  assert.throws(()=>a.updateGround({...edit,x:94},ink.fill(255)))
  const blocks=check({sample:157,hidden})
  assert.equal(blocks.reduce((x,y)=>x+y),1)
  assert.equal(blocks.at(-1),1)
  assert.throws(()=>a.patch({hidden:['bogus']}))
  assert.throws(()=>a.patch({palette:[]}))
  assert.throws(()=>a.patch({viewport:{x:1}}))
  for(let i=0;i<80;i++){
    const req={sample:BigInt(i)*23456789100000n,hidden:hidden.slice(i%3)}
    if(i%2)req.phases={turn:[i,97]}
    if(i===13)a.draw(req)
    check(req)
  }
})

test('resident span commands reconstruct exact seeks, palettes and edited grounds',async()=>{
  for(const ground of [undefined,new Uint8Array(96*48*4).fill(255)]){
    const scene=await open(input,{life,ground,patches:true})
    const r=await scene.createRenderer()
    scene.close()
    const src=r.spanSource()
    const words=new Uint32Array(src.copyProgram().buffer)
    const palette=Array.from({length:words[5]+1},(_,i)=>0xff010203+i)
    for(const req of [{sample:0},{sample:2n**64n-1n},{phases:{turn:[-1,5],swell:[5,9]}},
      {sample:23000,palette},...(ground?[{hidden:['turn'],sample:4},{hidden:['swell'],palette}]:[])]){
      const {background,commands}=src.select(req)
      const frame=ground?new Uint32Array(ground.slice().buffer):new Uint32Array(96*48).fill(background)
      for(let j=0;j<commands.length;j+=3){
        const [start,count,ink]=commands.subarray(j,j+3)
        for(let k=start;k<start+count*2;k+=2){
          const x=words[k]%1720,y=Math.floor(words[k]/1720)
          frame.fill(ink,y*96+x,y*96+x+words[k+1]-words[k])
        }
      }
      assert.deepEqual(frame,new Uint32Array(r.draw(req).buffer))
      commands.fill(0)
      src.copyProgram().fill(0)
      assert(src.select(req).commands.some(Boolean))
      assert(r.patch({sample:0}).blocks.every(Boolean))
    }
    assert.throws(()=>src.select({palette:[0]}))
    assert.throws(()=>src.select({viewport:{}}))
    assert.throws(()=>src.select({phases:{turn:[1,0]}}))
    if(ground){
      const full=src.groundPatch()
      assert.equal(src.groundPatch(full.revision),null)
      const rect={x:95,y:47,width:1,height:1}
      const value=new Uint8Array([0,2,4,255])
      r.updateGround(rect,value)
      assert.deepEqual(src.groundPatch(full.revision),{...rect,data:value,revision:1})
      value[0]=23
      r.updateGround(rect,value)
      assert.equal(src.groundPatch(full.revision).data.length,96*48*4)
      src.groundPatch().data.fill(0)
      assert.equal(src.groundPatch().data.at(-4),23)
      r.setGround(ground)
      assert.equal(src.groundPatch(2).width,96)
    }else{
      assert.equal(src.groundPatch(),null)
      assert.throws(()=>src.select({hidden:['turn']}))
    }
    r.close()
    assert.throws(()=>src.select({sample:0}),/closed/)
    assert.throws(()=>src.copyProgram(),/closed/)
  }
})

test('resident allocator rejects excessive programs before GPU creation or copying',async()=>{
  const {resident}=await import('./tiles/resident.mjs')
  const canvas={width:3,height:1,getContext(){assert.fail('Opened context')}}
  const tiles=Array.from({length:3},()=>({renderer:{spanSource:()=>({
    width:1,height:1,bytes:1024,ground:true,copyProgram(){assert.fail('Copied program')}
  })}}))
  assert.throws(()=>resident(canvas,tiles,{limit:32+3*(1024+4)-1}),/budget/)
  assert.throws(()=>resident(canvas,tiles.slice(1)),/grid/)
})

test('Blood admission matches legacy inspection through empty poses, last pixel and wrap',async()=>{
  // Rename just this export to exercise the old Wasm contract.
  const legacy=Buffer.from(life)
  const name=legacy.indexOf('program_bounds')
  assert.ok(name>0)
  legacy[name]=88
  const {instance}=await WebAssembly.instantiate(legacy)
  assert.equal(instance.exports.program_bounds,undefined)
  const count=4096,start=15+count
  const words=new Uint32Array(start+4)
  words.set([0x3142464c,1720,720,60,1,1,0,0xff000000,
    count,1,0,0xffffffff,0,count])
  words.fill(start+2,14,start-1)
  words[14]=start
  words[start-1]=start+4
  words.set([0,5,1720*720-1,1720*720],start)
  for(const source of [input,new Uint8Array(words.buffer)]){
    const scenes=await Promise.all([life,legacy].map(life=>open(source,{life})))
    assert.deepEqual(scenes[0].info.cost,scenes[1].info.cost)
    const [current,previous]=await Promise.all(scenes.map(s=>s.createRenderer()))
    for(const [a,b] of [[0,1],[1,2],[4094,4095],[4095,4096],[71,288],[2n**64n-1n,0]]){
      assert.deepEqual(current.damage(a,b),previous.damage(a,b))
      const q={sample:a,outputWidth:37,outputHeight:19}
      assert.equal(current.nextChange(q),previous.nextChange(q))
    }
    if(source!==input){
      assert.deepEqual(current.damage(4094,4095),{x:1719,y:719,width:1,height:1})
      assert.equal(current.damage(1,2),null)
    }
    current.close()
    previous.close()
    scenes.forEach(s=>s.close())
  }
})

test('Blood layer bounds reject bad extents, segments and scratch lengths',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const base=e.memory.grow(1)*65536,out=base+128
  const words=new Uint32Array(e.memory.buffer,base,15)
  words.set([0x3142464c,10,2,60,0,1,0,0xff000000,0xffffffff,64,1,13,15,1723,1730])
  const run=(offset=8,n=7)=>e.program_bounds(base,words.length,offset,out,n)
  assert.equal(run(),1)
  assert.deepEqual([...new Uint32Array(e.memory.buffer,out,7)],[1,7,2,65539,131082,65539,131082])
  assert.equal(run(8,5),1)
  for(const n of [0,4,6,8])assert.equal(run(8,n),0)
  for(const offset of [0,12,0xffffffff])assert.equal(run(offset),0)
  for(const [i,n] of [[1,0],[2,1],[10,4097],[11,12],[12,14],[12,16],[13,1730],[14,1731]]){
    const old=words[i]
    words[i]=n
    assert.equal(run(),0)
    words[i]=old
  }
})

test('shared layered views keep separate outputs and survive a nested palette read',async()=>{
  const scene=await open(input,{life})
  assert.equal(scene.info.memory.shared,true)
  const [a,b]=await Promise.all([scene.createRenderer(),scene.createRenderer()])
  const initial=a.draw({sample:1}),saved=initial.slice()
  const original=a.spanSource().copyProgram()
  const palette=Array.from({length:new DataView(original.buffer).getUint32(20,true)+1},(_,i)=>0xff010000+i)
  const request={phases:{turn:[2,5],swell:[1,3]},palette}
  const expected=b.draw(request).slice()
  const nested=palette.slice()
  Object.defineProperty(nested,0,{get(){
    b.draw({phases:{turn:[0,1],swell:[0,1]}})
    return palette[0]
  }})
  const dest=new Uint8ClampedArray(initial.length)
  dest.set=()=>{throw Error('must not pass private memory to caller methods')}
  a.draw({...request,palette:nested},dest)
  assert.deepEqual(dest.slice(),expected)
  assert.deepEqual(initial,saved)
  assert.deepEqual(b.spanSource().copyProgram(),original)
  assert.throws(()=>a.draw({...request,hidden:['turn']}))
  assert.deepEqual(b.spanSource().copyProgram(),original)
  assert.throws(()=>a.draw({},initial),/caller-owned/)
  a.close()
  scene.close()
  assert.deepEqual(b.draw({sample:1}),saved)
  b.close()
})

test('editable and retained views keep private state, projections match shared playback',async()=>{
  const scenes=await Promise.all([{}, {patches:true},{ground:new Uint8Array(18432).fill(255)}]
    .map(options=>open(input,{life,...options})))
  assert.deepEqual(scenes.map(s=>s.info.memory.shared),[true,false,false])
  const [a,b,c]=await Promise.all(scenes.map(s=>s.createRenderer()))
  for(const sample of [0n,288n,2n**64n-1n]){
    const q={sample,viewport:{x:3,y:9,width:87,height:33},outputWidth:113,outputHeight:21}
    const out=new Uint8Array(4*113*21+1).fill(37)
    a.draw(q,out)
    assert.equal(out.at(-1),37)
    assert.deepEqual(out.slice(0,-1),new Uint8Array(b.draw(q)))
    assert.deepEqual(b.patch({sample}).rgba,a.draw({sample}))
  }
  for(const r of [a,b,c])r.close()
  for(const s of scenes)s.close()
})

test('bounded Blood projection agrees with full draws across crops, clocks, palette and mixed scaling',async()=>{
  const legacy=Buffer.from(life)
  const pos=legacy.indexOf('program_project')
  assert.ok(pos>=0)
  legacy[pos]=88
  const scene=await open(input,{life,limits:{maxPixels:4096}})
  const reference=await open(input,{life:legacy})
  assert.equal(scene.info.memory.projected,true)
  assert.equal(scene.info.memory.capacityPixels,4096)
  assert.equal(reference.info.memory.projected,false)
  const a=await scene.createRenderer(),b=await reference.createRenderer()
  let seed=431
  const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n
  const count=new DataView(a.spanSource().copyProgram().buffer).getUint32(20,true)+1
  for(let i=0;i<512;i++){
    const x=rnd(96),y=rnd(48),width=rnd(96-x)+1,height=rnd(48-y)+1
    const q={sample:i%3===0?2n**64n-1n:BigInt(rnd(3000)),viewport:{x,y,width,height},
      outputWidth:1+rnd(128),outputHeight:1+rnd(32)}
    if(i%2)q.phases={turn:[rnd(997),997]}
    if(i%5===0)q.palette=Array.from({length:count},()=>0xff000000+rnd(0x1000000))
    assert.deepEqual(a.draw(q),b.draw(q))
    assert.equal(a.nextChange(q),b.nextChange(q))
  }
  assert.throws(()=>a.draw(),/output/)
  assert.deepEqual(a.spanSource().copyFoundation(),b.spanSource().copyFoundation())
  a.close();b.close();scene.close();reference.close()
})

test('small views keep enough scratch for a full static foundation and reject malformed projections',async()=>{
  const area=1720*720
  const words=Uint32Array.of(0x3142464c,1720,720,60,0,1,0,0xff000000,
    0xff0000ff,64,1,13,15,area-1,area)
  const scene=await open(new Uint8Array(words.buffer),{life,limits:{maxPixels:1}})
  assert.equal(scene.info.memory.scratchBytes,area)
  const r=await scene.createRenderer()
  const q={viewport:{x:1719,y:719,width:1,height:1}}
  assert.deepEqual([...r.draw(q)],[255,0,0,255])
  const foundation=r.spanSource().copyFoundation()
  assert.equal(foundation.length,area)
  assert.equal(foundation.at(-1),1)
  assert.deepEqual([...r.draw(q)],[255,0,0,255])
  r.close()
  scene.close()
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const base=e.memory.grow(1)*65536,table=base+128,out=table+2048
  new Uint32Array(e.memory.buffer,base,words.length).set(words)
  assert.equal(e.program_index(base,words.length,table,129),1)
  const run=(x,y,w,h,cols,rows,n=1)=>e.program_project(base,words.length,table,129,
    out,n,0n,base,0,x,y,w,h,cols,rows)
  const ground=e.memory.grow(Math.ceil(area/16384))*65536
  const pixel=new Uint32Array(e.memory.buffer,out,1)
  const view=(n,mask)=>e.program_view(base,words.length,table,129,out,1,0n,base,0,1719,719,1,1,1,1,ground,n,mask)
  pixel[0]=123
  for(const [length,mask] of [[0,1n],[1,0n],[area,1n]]){
    assert.equal(view(length,mask),0)
    assert.equal(pixel[0],123)
  }
  assert.equal(run(1719,719,1,1,1,1),1)
  assert.equal(pixel[0],0xff0000ff)
  for(const args of [[0xffffffff,0,2,1,1,1],[0,720,1,1,1,1],[0,0,1,1,2,1,2],
      [0,0,1,1,1,1,0],[0,0,1,1,1,0,0]]){
    assert.equal(run(...args),0)
    assert.equal(pixel[0],0xff0000ff)
  }
})

test('compact views sample private ground edits and preserve full-draw visibility',async()=>{
  const {pattern}=await import('./layer-fixture.mjs')
  const bytes=pattern(2)
  const ground=new Uint8Array(640*360*4)
  for(let i=0;i<640*360;i++)ground.set([i,i>>8,i>>16,255],4*i)
  const scene=await open(bytes,{life,ground,limits:{maxPixels:4096}})
  const reference=await open(bytes,{life,ground,patches:true})
  const {projected,shared,capacityPixels}=scene.info.memory
  assert.deepEqual([projected,shared,capacityPixels],[true,false,4096])
  const a=await scene.createRenderer(),b=await reference.createRenderer(),c=await scene.createRenderer()
  const rect={x:304,y:197,width:1,height:1}
  const clocks=['clock-0','clock-1']
  const point={viewport:rect,hidden:clocks}
  const original=ground.slice(4*(197*640+304),4*(197*640+305))
  const edit=Uint8Array.of(7,5,3,255)
  for(const r of [a,b])r.updateGround(rect,edit)
  assert.throws(()=>a.updateGround(rect,new Uint8Array(4)),/opaque/)
  assert.deepEqual([...a.draw(point)],[...edit])
  assert.deepEqual([...c.draw(point)],[...original])
  for(const hidden of [[],[clocks[0]],[clocks[1]],clocks]){
    for(const sample of [0n,211n,2n**64n-1n]){
      const q={sample,hidden,viewport:{x:39,y:17,width:501,height:312},outputWidth:127,outputHeight:29}
      assert.deepEqual(a.draw(q),b.draw(q))
      q.viewport.width=71
      q.phases={'clock-0':[1,7]}
      q.palette=[0xff012345,0xff556677,0xff998877]
      assert.deepEqual(a.draw(q),b.draw(q))
      assert.equal(a.nextChange(q),b.nextChange(q))
    }
  }
  c.setGround(new Uint8Array(ground.length).fill(255))
  assert.deepEqual([...c.draw(point)],[255,255,255,255])
  assert.deepEqual([...a.draw(point)],[...edit])
  for(const r of [a,b,c])r.close()
  scene.close()
  reference.close()
})

test('destination history matches an independent pixel diff after seeks, edits, resize and invalid input',async()=>{
  await assert.rejects(open(input,{life,patches:'view'}),/maxPixels/)
  const legacy=Buffer.from(life)
  legacy[legacy.indexOf('program_delta')]=88
  await assert.rejects(open(input,{life:legacy,patches:'view',limits:{maxPixels:1}}),/patch support/)
  const ground=new Uint8Array(96*48*4).fill(255)
  const scene=await open(input,{life,ground,patches:'view',limits:{maxPixels:8192}})
  const reference=await open(input,{life,ground,patches:true})
  const a=await scene.createRenderer(),b=await reference.createRenderer(),other=await scene.createRenderer()
  let prev,w,h,count=0
  function check(q){
    const expected=b.draw(q).slice()
    const {rgba,blocks,columns,rows,width,height}=a.patch(q)
    assert.deepEqual(rgba,expected)
    assert.equal(columns,Math.ceil(width/8))
    assert.equal(rows,Math.ceil(height/8))
    const dirty=new Uint32Array(columns*rows)
    if(!prev||width!==w||height!==h)dirty.fill(1)
    else for(let j=0;j<expected.length;j++){
      if(expected[j]===prev[j])continue
      const i=j>>2
      dirty[Math.floor(i/width/8)*columns+Math.floor(i%width/8)]=1
    }
    assert.deepEqual(blocks,dirty)
    if(blocks.some(Boolean)&&blocks.some(v=>!v))count++
    prev=expected;w=width;h=height
  }
  for(const [outputWidth,outputHeight] of [[97,21],[15,111],[1,511],[512,1],[96,48],[48,96],[32,19]]){
    for(let i=0;i<36;i++){
      const q={sample:i===35?2n**64n-1n:i*173,outputWidth,outputHeight}
      if(i%4)q.viewport={x:i%7,y:i%5,width:87,height:42}
      if(i%3)q.phases={swell:[-i,37]}
      if(i%5)q.hidden=i%2?['turn']:['swell']
      if(i%7===0){
        const value=Uint8Array.of(3,4,i,255)
        for(const v of [a,b])v.updateGround({x:47,y:23,width:1,height:1},value)
      }
      check(q)
      other.patch({...q,sample:1})
      assert.throws(()=>a.patch({...q,outputWidth:8193}))
      assert.throws(()=>a.patch({...q,palette:[0]}))
      check(q)
      if(i===21){a.invalidate();prev=null;check(q)}
      if(i===23){a.draw(q);prev=null;check(q)}
    }
  }
  assert.ok(count>0)
  for(const v of [a,b,other])v.close()
  scene.close();reference.close()
})

test('tiny patches retain bounded output and suppress changes behind static ink',async()=>{
  const area=1720*720
  const words=Uint32Array.of(0x3142464c,1720,720,60,0,1,0,0xff000000,
    0xff0000ff,64,1,13,15,area-1,area)
  const ground=new Uint8Array(4*area).fill(255)
  const scene=await open(new Uint8Array(words.buffer),{life,ground,patches:'view',limits:{maxPixels:1}})
  assert.equal(scene.info.memory.historyBytes,8)
  const r=await scene.createRenderer()
  const viewport={x:1719,y:719,width:1,height:1}
  assert.equal(r.patch({viewport}).blocks[0],1)
  r.updateGround(viewport,Uint8Array.of(8,9,10,255))
  assert.equal(r.patch({viewport}).blocks[0],0)
  const q={viewport,palette:[0xff000000,0xffaa44ff]}
  assert.equal(r.patch(q).blocks[0],1)
  assert.equal(r.patch(q).blocks[0],0)
  r.close();scene.close()
})

test('source strips preserve final ink on arbitrary seeks, partial blocks, ground edits and clock toggles',async()=>{
  const {strips}=await import('./layer-fixture.mjs')
  const width=259,height=131
  for(const spots of [1,9,131]){
    const data=strips({width,height,spots})
    const ground=new Uint8Array(width*height*4).fill(255)
    const scene=await open(data,{life,ground,patches:true})
    const a=await scene.createRenderer(),b=await scene.createRenderer()
    const visible=new Uint32Array(width*height)
    for(let i=0;i<129;i++){
      const sample=i===128?2n**64n-1n:i*47
      const q={sample,hidden:i%11===1?['clock-0']:[]}
      if(i%3===0)q.phases={'clock-0':[i*11,137]}
      if(i%4===0){
        const x=i===0?width-1:(i*17)%width,y=i===0?height-1:(i*31)%height
        for(const view of [a,b])view.updateGround({x,y,width:1,height:1},Uint8Array.of(i,4,5,255))
      }
      if(i%41===0)a.invalidate()
      const {rgba,blocks,columns}=a.patch(q)
      const expected=b.draw(q)
      assert.deepEqual(rgba,expected)
      const pixels=new Uint32Array(rgba.buffer)
      for(let j=0;j<blocks.length;j++){
        if(!blocks[j])continue
        const x=(j%columns)*8,y=Math.floor(j/columns)*8
        for(let v=y;v<Math.min(y+8,height);v++){
          const start=v*width+x
          visible.set(pixels.subarray(start,start+Math.min(width-x,8)),start)
        }
      }
      assert.deepEqual(visible,pixels)
    }
    a.close();b.close();scene.close()
  }
  const cap=await open(input,{life,patches:true,limits:{maxPixels:1}})
  const r=await cap.createRenderer()
  assert.throws(()=>r.patch(),/pixel limit/)
  r.close();cap.close()
})

test('magnification preserves centre samples and exact damage through grid and aspect changes',async()=>{
  const ground=new Uint8Array(Uint32Array.from({length:96*48},(_,i)=>0xff000000+i).buffer)
  const scene=await open(input,{life,patches:'view',ground,limits:{maxPixels:3440*1440}})
  const view=await scene.createRenderer(),ref=await scene.createRenderer()
  let prev,lastW,lastH
  for(const [w,h] of [[3440,1440],[367,113],[113,367],[3440,1],[1,1440],[31,8],[30,7]]){
    const storage=new Uint8Array(w*h*4+9).fill(0xa5)
    for(let i=0;i<8;i++){
      const sample=i===7?2n**64n-1n:i*97
      const viewport={x:i%3,y:i%4,width:i<3?81:i<6?67:1,height:i<3?39:i<6?35:1}
      const q={sample,viewport,outputWidth:w,outputHeight:h}
      const {rgba,blocks,columns}=view.patch(q)
      const target=storage.subarray(i%4,i%4+w*h*4+2)
      storage.fill(0xa5)
      ref.draw(q,target)
      assert.ok(storage.subarray(0,i%4).every(v=>v===0xa5))
      assert.ok(storage.subarray(i%4+w*h*4).every(v=>v===0xa5))
      assert.ok(Buffer.from(rgba.buffer).equals(target.subarray(0,w*h*4)))
      const src=new Uint32Array(ref.draw({sample}).buffer)
      const current=new Uint32Array(rgba.buffer)
      const dirty=new Uint32Array(blocks.length)
      for(let y=0;y<h;y++){
        const row=(viewport.y+Math.floor((2*y+1)*viewport.height/(2*h)))*96+viewport.x
        for(let x=0;x<w;x++){
          const ink=src[row+Math.floor((2*x+1)*viewport.width/(2*w))]
          if(current[y*w+x]!==ink)assert.fail('Incorrect centre sample at '+[x,y])
          if(w!==lastW||h!==lastH||ink!==prev[y*w+x])dirty[(y>>3)*columns+(x>>3)]=1
        }
      }
      assert.deepEqual(blocks,dirty)
      prev=current.slice()
      lastW=w;lastH=h
    }
  }
  ref.close();view.close();scene.close()
})

test('old Wasm falls back to general comparison and malformed repeated grids leave history intact',async()=>{
  const legacy=Buffer.from(life)
  const at=legacy.indexOf('program_repeat')
  assert.ok(at>0)
  legacy[at]=88
  const scene=await open(input,{life:legacy,patches:'view',limits:{maxPixels:513*198}})
  const r=await scene.createRenderer(),q={outputWidth:513,outputHeight:198}
  assert.ok(r.patch(q).blocks.every(Boolean))
  assert.ok(!r.patch(q).blocks.some(Boolean))
  r.close();scene.close()
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const start=e.memory.grow(1)*65536
  const data=new Uint32Array(e.memory.buffer,start,128).fill(17)
  for(const [cols,rows,n,count] of [[0,2,64,1],[2,2,63,1],[2,2,64,0],[1,9,64,1]]){
    assert.equal(e.program_repeat(start,cols*rows,cols,rows,start+64,n,8,8,start+400,count),0)
    assert.ok(data.every(v=>v===17))
  }
})

test('incremental horizontal edges equal centre sampling across integer and fractional zoom',async()=>{
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const base=e.memory.grow(2)*65536
  const grid=new Uint32Array(e.memory.buffer,base,1720)
  const output=new Uint32Array(e.memory.buffer,base+8192,3440*4)
  const dirty=new Uint32Array(e.memory.buffer,base+65536,430)
  for(let i=0;i<grid.length;i++)grid[i]=0xff000000+i
  const check=(cols,w)=>{
    output.fill(0,0,w*4)
    assert.equal(e.program_repeat(base,cols,cols,1,output.byteOffset,w*4,w,4,dirty.byteOffset,Math.ceil(w/8)),1)
    for(let i=0;i<w;i++){
      const expected=grid[Math.floor((2*i+1)*cols/(2*w))]
      if(output[i]!==expected||output[3*w+i]!==expected)assert.fail('Incorrect horizontal edge at '+[cols,w,i])
    }
  }
  for(let cols=1;cols<=96;cols++)for(let w=cols;w<=257;w++)check(cols,w)
  for(let cols=1;cols<=1720;cols++)check(cols,3440)
})

test('magnified source damage agrees with full comparison through camera, ink and visibility changes',async()=>{
  const {strips}=await import('./layer-fixture.mjs')
  const baseline=Buffer.from(life)
  const pos=baseline.indexOf('program_expand')
  assert.ok(pos>0)
  baseline[pos]=88
  const width=259,height=131
  const ground=new Uint8Array(width*height*4).fill(255)
  for(const spots of [1,37,131]){
    const data=strips({width,height,spots})
    const scenes=await Promise.all([life,baseline].map(life=>open(data,{life,ground,
      patches:'view',limits:{maxPixels:619*303}})))
    assert.equal(scenes[0].info.memory.historyBytes-scenes[1].info.memory.historyBytes,4*33*17)
    const views=await Promise.all(scenes.map(s=>s.createRenderer()))
    for(let i=0;i<80;i++){
      const q={sample:i===79?2n**64n-1n:i*31,outputWidth:619,outputHeight:303}
      if(i%5===3)q.hidden=['clock-0']
      if(i%9===2)q.phases={'clock-0':[i,79]}
      if(i%17===6)q.viewport={x:1,y:5,width:239,height:111}
      if(i%23===8)q.palette=[0xff010203,0xff123456,0xff889900,0xff112233]
      if(i%13===7){q.outputWidth=311;q.outputHeight=150}
      if(i%19===5)q.outputHeight=109
      for(const r of views){
        if(i%14===7)r.updateGround({x:258,y:130,width:1,height:1},Uint8Array.of(i,55,77,255))
        if(i%11===5)r.spanSource().select({sample:8})
        if(i%23===3)r.setGround(ground)
        if(i%13===4)r.invalidate()
        if(i%17===9)r.draw(q)
      }
      const [a,b]=views.map(r=>r.patch(q))
      assert.ok(Buffer.from(a.rgba.buffer).equals(new Uint8Array(b.rgba.buffer)),'sample '+i)
      assert.deepEqual(a.blocks,b.blocks)
      assert.ok(views[0].patch(q).blocks.every(v=>!v))
    }
    views.forEach(r=>r.close())
    scenes.forEach(s=>s.close())
  }
})

test('saved output reservation validates dimensions and checksum before allocation',async()=>{
  const {openEdition,outputLimit}=await import('./request.mjs')
  const {crc}=await import('./media/index.mjs')
  const scene=await openEdition(input,{life})
  const bytes=scene.save({sample:7n,outputWidth:117,outputHeight:245})
  assert.equal(outputLimit(bytes),117*245)
  assert.throws(()=>outputLimit(bytes.slice(1)))
  bytes[12]^=1
  assert.throws(()=>outputLimit(bytes))
  for(const [offset,n] of [[36,0],[40,1441],[36,3441],[0,0]]){
    const altered=scene.save({sample:1n})
    const v=new DataView(altered.buffer)
    v.setUint32(offset,n,true)
    v.setUint32(altered.length-4,crc(altered.subarray(0,-4)),true)
    assert.throws(()=>outputLimit(altered))
  }
  scene.close()
})

test('sparse expansion checks both partial edges and suppresses completely occluded ground damage',async()=>{
  const width=259,height=131,area=width*height
  const last=1720*(height-1)+width-1
  const data=Uint32Array.of(0x3142464c,width,height,60,0,1,0,0xff121212,
    0xff030201,64,1,13,15,last,last+1)
  const ground=new Uint8Array(area*4).fill(255)
  const q={outputWidth:801,outputHeight:399}
  const scene=await open(new Uint8Array(data.buffer),{life,patches:'view',ground,limits:{maxPixels:801*399}})
  const r=await scene.createRenderer()
  assert.ok(r.patch(q).blocks.every(Boolean))
  const value=Uint8Array.of(101,102,103,255)
  const rect={x:width-1,y:height-1,width:1,height:1}
  r.updateGround(rect,value)
  assert.ok(r.patch(q).blocks.every(v=>!v))
  rect.x--
  r.updateGround(rect,value)
  const {blocks,columns,rgba}=r.patch(q)
  assert.equal(blocks.reduce((sum,v)=>sum+v,0),1)
  assert.equal(blocks[blocks.length-2],1)
  assert.equal(columns,101)
  assert.deepEqual([...rgba.slice(-4)],[1,2,3,255])
  assert.deepEqual([...rgba.slice(-16,-12)],[...value])
  r.close();scene.close()
})

test('portable preflight checks an exact destination before drawing',async()=>{
  const {openEdition}=await import('./request.mjs')
  const {painting}=await import('./panorama/painting.mjs')
  for(const [media,spatial] of [[input,false],[painting(),true]]){
    const scene=await openEdition(media,{life,limits:{maxPixels:1024}})
    const q={sample:7n,outputWidth:32,outputHeight:32}
    const work=scene.preflight(q)
    assert.equal(work.outputBytes,4096)
    assert.equal(work.scope,spatial?'request':'scene')
    const r=await scene.createRenderer()
    if(spatial){
      const {writes,edges}=r.estimate(q)
      assert.deepEqual(work,{scope:'request',outputBytes:4096,writes,edges})
    }else assert.equal(work.maxSourceWrites,scene.info.cost.maxSourceWrites)
    for(const [name,value] of Object.entries(work)){
      if(name==='scope')continue
      assert.deepEqual(scene.preflight(q,{[name]:value}),work)
      assert.throws(()=>scene.preflight(q,{[name]:value-1}),RangeError)
    }
    assert.throws(()=>scene.preflight(q,{missing:1}),RangeError)
    assert.throws(()=>scene.preflight({...q,outputWidth:33}),RangeError)
    assert.throws(()=>scene.preflight({...q,phases:{unknown:[0,1]}}),RangeError)
    assert.equal(r.draw(q).length,work.outputBytes)
    r.close()
    scene.close()
    assert.throws(()=>scene.preflight(q),/closed/)
  }
})

test('playback preflight catches a future crossing, respects holds and bounds every phase',async()=>{
  const {openEdition}=await import('./request.mjs')
  const pn=(layers,mirror=null,overlay=[])=>new TextEncoder().encode('PN01'+JSON.stringify([
    'Crossing',128,128,24,[['move',17],['ripple',7]],[[1,1,0,0,255,-1,0]],layers,mirror,overlay]))
  const q={viewport:{width:64,height:64},outputWidth:3440,outputHeight:1440}
  const scene=await openEdition(pn([[0,0,[64,0,0,0],Array(65).fill([0,0,0,0,64,64])]]))
  assert.equal(scene.preflight(q).writes,3440*1440)
  assert.throws(()=>scene.preflight({...q,sample:8}),/budget/)
  assert.throws(()=>scene.preflightPlayback(q),/budget/)
  assert.equal(scene.preflightPlayback({...q,phases:{move:[0,1]}}).writes,3440*1440)
  scene.close()
  const shapes=[[0,2,1,3,14,24,28,5],[0,1,11,0,23,11],[0,0,2,5,21,6]]
  const moving=[0,5,[-8,2,41,46,16,-7],shapes]
  const s=await openEdition(pn([moving],[55,1,8,2],[[1,0,[13,50,24,72],shapes]]))
  for(const [x,y,w,h] of [[0,0,128,128],[34,71,11,20],[0,53,60,55],[36,0,31,96]]){
    for(const phases of [{},{move:[1,3]},{ripple:[6,7]}]){
      const r={viewport:{x,y,width:w,height:h},outputWidth:53,outputHeight:41,phases}
      const bound=s.preflightPlayback(r)
      assert.equal(bound.scope,'playback')
      for(let sample=0;sample<119;sample++){
        const one=s.preflight({...r,sample})
        assert.ok(one.writes<=bound.writes&&one.edges<=bound.edges)
      }
    }
  }
  s.close()
})

test('fitPlayback preserves the requested camera and time while checking every candidate',async()=>{
  const {openEdition}=await import('./request.mjs')
  const s=await openEdition(input,{life,limits:{maxPixels:1024}})
  const q={sample:(1n<<64n)-1n,viewport:{x:1,y:2,width:30,height:21},
    outputWidth:64,outputHeight:64,phases:{turn:[1,3]}}
  const original=s.save(q)
  const {request,work}=s.fitPlayback(q)
  assert.equal(request.outputWidth,32)
  assert.deepEqual(work,s.preflightPlayback(request))
  assert.deepEqual(s.save({...request,outputWidth:64,outputHeight:64}),original)
  assert.equal(s.fitPlayback(q,{outputBytes:4}).work.outputBytes,4)
  assert.throws(()=>s.fitPlayback(q,{outputBytes:3}),/budget/)
  assert.throws(()=>s.fitPlayback(q,{unknown:0}),/Invalid work/)
  assert.throws(()=>s.fitPlayback({...q,outputWidth:0}),/incompatible/)
  assert.deepEqual(s.save(q),original)
  s.close()
  assert.throws(()=>s.fitPlayback(q),/closed/)
})

test('layer transfer keeps exact PR01 semantics and uses the destination limits',async()=>{
  const {openEdition}=await import('./request.mjs')
  const {basicMole}=await import('./edition.mjs')
  const old=basicMole(file('programs/north-mole.qfp.gz'))
  const from=await openEdition(await packMedia(old,{clocks:['turn','swell']}),{life})
  const to=await openEdition(input,{life,limits:{maxPixels:1024}})
  const q={sample:(1n<<64n)-1n,outputWidth:32,outputHeight:32,
    viewport:{x:4,y:3,width:70,height:40},phases:{swell:[3,7]}}
  const record=from.save(q)
  const {request,work}=to.transferView(from,record,{maxSpans:259,outputBytes:4096})
  assert.deepEqual(to.save(request),to.save(q))
  assert.deepEqual(work,to.preflightPlayback(q))
  assert.throws(()=>to.restore(record),/incompatible/)
  assert.throws(()=>to.transferView(from,to.save(q)),/incompatible/)
  for(const key of ['maxSpans','maxWakeSpans','maxWakeEdges','maxSourceWrites','outputBytes']){
    assert.throws(()=>to.transferView(from,record,{[key]:work[key]-1}),{code:'PP_WORK_LIMIT'})
  }
  assert.throws(()=>to.transferView(from,from.save({...q,outputWidth:33})),{code:'PP_WORK_LIMIT'})
  for(const meta of [{clocks:['swell','turn']},{title:'Elsewhere',clocks:['turn','swell']}]){
    const other=await openEdition(await packMedia(old,meta),{life})
    assert.throws(()=>other.transferView(from,record),/Incompatible/)
    other.close()
  }
  record[12]^=1
  assert.throws(()=>to.transferView(from,record),/incompatible/)
  from.close()
  to.close()
})

test('indexed grid and destination limits are independent across draws, wakes and saved views',async()=>{
  const {openEdition}=await import('./request.mjs')
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const wire=file('packs/north-mole.qfp.gz')
  const limits={maxGridPixels:96*48,maxPixels:3440*1440}
  for(const maxGridPixels of [0,null,1.5,131073])
    await assert.rejects(open(wire,{indexed,limits:{maxGridPixels}}),/Grid budget/)
  await assert.rejects(open(input,{indexed,life,limits}),/Grid budget/)
  await assert.rejects(open(wire,{indexed,indexedScanout:()=>{},limits}),/Grid budget/)
  const scene=await openEdition(wire,{indexed,limits})
  const normal=await openEdition(wire,{indexed})
  const r=await scene.createRenderer(),ref=await normal.createRenderer()
  assert.equal(scene.info.memory.surfaceBytes,12*96*48)
  const q={sample:617n,viewport:{x:0,y:0,width:96,height:48},outputWidth:3440,outputHeight:1440}
  for(const request of [q,{...q,outputWidth:96,viewport:{...q.viewport,width:1720}},
      {...q,outputHeight:48,viewport:{...q.viewport,height:720}}]){
    const restored=scene.restore(scene.save(request))
    const {work}=scene.fitPlayback(restored)
    assert.equal(work.outputBytes,request.outputWidth*request.outputHeight*4)
    assert.equal(r.nextChange(request),ref.nextChange(request))
    const target=new Uint8Array(work.outputBytes)
    assert.equal(r.draw(request,target),target)
    assert.ok(Buffer.from(target).equals(Buffer.from(ref.draw(request))))
  }
  const bad={...q,viewport:{...q.viewport,width:97}}
  const sentinel=new Uint8Array(4*q.outputWidth*q.outputHeight).fill(49)
  for(const action of [()=>r.draw(bad,sentinel),()=>r.nextChange(bad),()=>scene.preflight(bad),
    ()=>scene.preflightPlayback(bad)])assert.throws(action,{code:'PP_WORK_LIMIT'})
  assert.equal(sentinel.findIndex(v=>v!==49),-1)
  const fit=scene.fitPlayback(bad)
  assert.ok(fit.work.outputBytes<sentinel.length)
  assert.ok(Buffer.from(r.draw(fit.request)).equals(Buffer.from(ref.draw(fit.request))))
  const tiny=await openEdition(wire,{indexed,limits:{...limits,maxPixels:99}})
  const t=await tiny.createRenderer()
  const tooBig={...q,outputWidth:10,outputHeight:10,viewport:{width:1,height:1}}
  assert.throws(()=>t.draw(tooBig),/output/)
  assert.throws(()=>t.nextChange(tooBig),/output/)
  assert.throws(()=>tiny.preflightPlayback(tooBig),/budget/)
  for(const handle of [t,tiny,r,ref,scene,normal])handle.close()
})

test('indexed retained output matches final pixel differences across cameras and lost surfaces',async()=>{
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const wire=readFileSync(new URL('../blood-native/packs/demo.qfp.gz',import.meta.url))
  const normal=await open(wire,{indexed}),ref=await normal.createRenderer()
  for(const compact of [false,true]){
    const limits={maxPixels:3440*1440,...compact?{maxGridPixels:131072}:{}}
    const scene=await open(wire,{indexed,limits,patches:compact?'auto':'view'})
    const r=await scene.createRenderer()
    let last,changed=0
    function verify(q){
      const expected=ref.draw(q).slice()
      const {rgba,blocks,width:w,height:h,columns,rows}=r.patch(q)
      assert.ok(Buffer.from(expected).equals(Buffer.from(rgba)))
      const mask=new Uint32Array(columns*rows)
      const newInk=new Uint32Array(expected.buffer,expected.byteOffset,w*h)
      if(!last||last.w!==w||last.h!==h)mask.fill(1)
      else for(let j=0;j<w*h;j++){
        if(last.ink[j]!==newInk[j])mask[Math.floor(j/w/8)*columns+((j%w)>>3)]=1
      }
      assert.deepEqual(blocks,mask)
      if(mask.some(Boolean)&&mask.some(v=>!v))changed++
      last={w,h,ink:newInk}
    }
    for(const [outputWidth,outputHeight] of [[199,83],[1,511],[512,1],[144,72],[513,257],[3440,1440]]){
      const q={outputWidth,outputHeight,viewport:{x:700,y:310,width:97,height:43},sample:617}
      verify(q)
      verify(q)
      assert.throws(()=>r.patch({...q,hidden:[]}))
      verify({...q,sample:113})
      q.viewport.x+=7
      verify(q)
      q.viewport.width=101
      verify(q)
      r.invalidate();last=null;verify(q)
      r.draw(q);last=null;verify(q)
    }
    if(!compact){
      verify({sample:327,outputWidth:1024,outputHeight:500})
      verify({sample:0,outputWidth:1024,outputHeight:500})
    }
    assert.ok(changed>0)
    r.close();scene.close()
  }
  ref.close();normal.close()
})

test('indexed adaptation never hides an unsampled pixel and recovers after dense pans',async()=>{
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const area=1720*720
  const pack=new Uint32Array(6+area+384)
  pack.set([0x31504651,1720,720,384,0,0])
  pack.fill(0xff000000,6,6+area)
  // 32x32 probes hit only odd coordinates. The isolated white corner
  // occupies exactly one 8x8 output cell and escapes every probe.
  pack[6+32]=0xffffffff
  for(let y=0;y<32;y++)pack.fill(0xffbbbbbb,6+64+y*1720,6+96+y*1720)
  const limits={maxGridPixels:1024,maxPixels:256*256}
  const scene=await open(new Uint8Array(pack.buffer),{indexed,limits,patches:'view'})
  const r=await scene.createRenderer(),other=await scene.createRenderer()
  const at=x=>({viewport:{x,width:32,height:32},outputWidth:256,outputHeight:256})
  const quiet=result=>assert.ok(result.blocks&&!result.blocks.some(Boolean))
  assert.equal(r.updateIndexed(at(0)).blocks,null)
  assert.equal(other.updateIndexed(at(64)).blocks,null)
  const single=r.updateIndexed(at(32))
  assert.equal(single.blocks[0],1)
  assert.ok(!single.blocks.subarray(1).some(Boolean))
  assert.equal(single.rgba[0],255)
  assert.equal(single.rgba[8*4],0)
  assert.throws(()=>r.updateIndexed(at(1710)))
  quiet(r.updateIndexed(at(32)))
  quiet(other.updateIndexed(at(64)))
  assert.equal(r.updateIndexed(at(64)).blocks,null)
  quiet(r.updateIndexed(at(64)))
  assert.ok(!r.patch(at(64)).blocks.some(Boolean))
  assert.equal(r.updateIndexed(at(64)).blocks,null)
  r.invalidate()
  assert.equal(r.updateIndexed(at(64)).blocks,null)
  const peak=scene.info.memory.linearBytes
  r.close()
  for(let i=0;i<80;i++){
    const v=await scene.createRenderer()
    assert.equal(v.updateIndexed(at(32)).blocks,null)
    quiet(v.updateIndexed(at(32)))
    v.close()
  }
  assert.equal(scene.info.memory.linearBytes,peak)
  other.close();scene.close()
})

test('Blood transfer hint distinguishes contiguous, scattered and moving changes at equal area',async()=>{
  const wasm=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const {instance:{exports:e}}=await WebAssembly.instantiate(wasm)
  e.__wasm_call_ctors()
  const grid=e.blood_alloc(1024,16),prior=e.blood_alloc(1024,16)
  const data=new Uint32Array(e.memory.buffer,grid,256)
  const before=new Uint32Array(e.memory.buffer,prior,256)
  function probe(n,stride,moving){
    before.fill(0);data.fill(0)
    for(let i=0;i<n;i++)data[i*stride]=1
    const hint=e.q_dense(grid,256,16,16,prior,256,moving)
    assert.deepEqual(before,data)
    assert.equal(e.q_dense(grid,256,16,16,prior,256,moving),0)
    return hint
  }
  assert.equal(probe(32,1,0),0)
  assert.equal(probe(32,1,1),1)
  assert.equal(probe(32,2,0),1)
  assert.equal(probe(31,2,1),0)
  assert.equal(probe(64,1,0),1)
  before.fill(77)
  for(const [length,w,h,count] of [[255,16,16,256],[256,0,16,256],[256,16,16,255]]){
    assert.equal(e.q_dense(grid,length,w,h,prior,count,1),0)
    assert.ok(before.every(n=>n===77))
  }
})

test('layered history grows with the largest patched view and preserves Blood bindings',async()=>{
  const scene=await open(input,{life,patches:'auto',limits:{maxPixels:3440*1440}})
  const reference=await open(input,{life})
  const r=await scene.createRenderer(),ref=await reference.createRenderer()
  const memory=scene.info.memory,initial=memory.linearBytes
  assert.ok(initial<2*1024*1024,'reserved an ultrawide frame at open')
  let peak=initial
  for(const [w,h] of [[137,55],[880,410],[3440,1440],[126,31]]){
    const q={outputWidth:w,outputHeight:h,sample:287n,phases:{turn:[2,5]}}
    const patch=r.patch(q)
    assert.ok(patch.blocks.every(Boolean))
    assert.deepEqual(patch.rgba,ref.draw(q))
    assert.deepEqual(r.events(q),ref.events(q))
    assert.equal(r.nextChange(q),ref.nextChange(q))
    assert.ok(!r.patch(q).blocks.some(Boolean))
    if(w===137)assert.ok(memory.linearBytes<2*1024*1024)
    if(w===880||w===3440)assert.ok(memory.linearBytes>peak)
    if(w===126)assert.equal(memory.linearBytes,peak)
    peak=memory.linearBytes
    assert.ok(peak<=initial+memory.historyBytes+65536)
  }
  r.close();ref.close();scene.close();reference.close()
})

test('tall patches count the merged rectangles against the upload budget',async()=>{
  const scene=await open(input,{life,patches:'view',limits:{maxPixels:1280*536}})
  const r=await scene.createRenderer()
  const at=sample=>r.updateView({sample,outputWidth:1280,outputHeight:536})
  assert.equal(at(0).uploadPixels,1280*536)
  at(12)
  const u=at(24)
  assert.equal(u.uploadPixels,64*u.blocks.reduce((sum,n)=>sum+n,0))
  assert.ok(u.uploadCalls>0&&u.uploadCalls<=32)
  assert.equal(at(24).uploadCalls,0)
  r.close();scene.close()
})

test('the 33rd separate patch replaces the entire upload plan with one frame',async()=>{
  for(const count of [32,33]){
    const width=count*16
    const words=[0x3142464c,width,8,60,1,1,0,0xff121212,2,1,0,
      0xffabcdef,0,2,17,17,17+2*count]
    for(let i=0;i<count;i++)words.push(i*16,i*16+1)
    const scene=await open(new Uint8Array(Uint32Array.from(words).buffer),
      {life,patches:'view',limits:{maxPixels:width*8}})
    const r=await scene.createRenderer()
    r.updateView()
    const result=r.updateView({sample:1})
    assert.equal(result.uploadCalls,count===32?32:1)
    assert.equal(result.uploadPixels,count===32?32*64:width*8)
    assert.equal(result.fullUpload,count===33)
    r.close();scene.close()
  }
})

test('adaptive indexed scratch grows with sampled centres, then preserves the full index',async t=>{
  const {openEdition}=await import('./request.mjs')
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const limits={maxPixels:3440*1440}
  const options={indexed,limits,patches:'auto',indexedScratch:'adaptive'}
  await assert.rejects(openEdition(input,{life,indexedScratch:'unknown'}),/indexed scratch policy/)
  for(const wire of [file('packs/north-mole.qfp.gz'),readFileSync(new URL('../experiments/longform/demo.qfp.gz',import.meta.url))]){
    const scene=await openEdition(wire,options),normal=await openEdition(wire,{indexed})
    const r=await scene.createRenderer(),peer=await scene.createRenderer(),ref=await normal.createRenderer()
    const memory=scene.info.memory,base=memory.linearBytes
    assert.ok(base+9000000<normal.info.memory.linearBytes,'reserved both full surfaces')
    const at=(w,h,x=0)=>({outputWidth:w,outputHeight:h,sample:BigInt(w*h+x),
      viewport:{x,y:0,width:1720-x,height:720}})
    function check(q){
      const request=scene.restore(normal.save(q))
      const expected=ref.draw(request)
      assert.equal(r.nextChange(request),ref.nextChange(request))
      const result=r.updateView(request)
      assert.deepEqual(result.rgba,expected)
      assert.equal(r.updateView(request).uploadCalls,0)
      return memory.linearBytes
    }
    const first=check(at(137,55))
    assert.ok(first<=base+2*65536)
    assert.equal(check(at(137,55,1)),first)
    const magnified={...at(3440,1440),viewport:{x:70,y:20,width:96,height:48}}
    assert.equal(check(magnified),first)
    const edge=check(at(512,256))
    assert.ok(edge>first&&edge<=base+25*65536)
    assert.equal(check(at(127,53,17)),edge)
    const fail=t.mock.method(WebAssembly.Memory.prototype,'grow',()=>{throw RangeError('growth denied')})
    try{
      assert.throws(()=>r.updateView(at(513,256)),/growth denied/)
      assert.equal(check(at(127,53,17)),edge)
    }finally{fail.mock.restore()}
    const large=check(at(513,256))
    assert.ok(large>edge&&large<base+6000000)
    assert.deepEqual(peer.draw(at(30,52)),ref.draw(at(30,52)))
    assert.equal(memory.linearBytes,large)
    assert.deepEqual(r.draw({sample:8}),ref.draw({sample:8}))
    const peak=memory.linearBytes
    assert.ok(peak>large&&peak<=base+8*1720*720+2*65536)
    r.invalidate()
    assert.equal(check(at(137,55)),peak)
    assert.equal(check({...at(1720,720),sample:(1n<<64n)-1n}),peak)
    assert.equal(check(at(513,256,1)),peak)
    r.close();peer.close();ref.close();scene.close();normal.close()
  }
})

test('indexed idle trim releases the large grid and survives failed replacement',async t=>{
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const wire=readFileSync(new URL('../experiments/longform/demo.qfp.gz',import.meta.url))
  const options={indexed,limits:{maxPixels:3440*1440},patches:'auto',indexedScratch:'adaptive'}
  const scene=await open(wire,options),r=await scene.createRenderer(),peer=await scene.createRenderer()
  const memory=scene.info.memory,base=memory.linearBytes
  const small={outputWidth:137,outputHeight:55,sample:617n}
  const large={outputWidth:3440,outputHeight:1440,sample:383n}
  const expected=peer.draw(small)
  assert.equal(r.trimIndexed(),0)
  assert.throws(()=>r.trimIndexed(-1),RangeError)
  r.updateView(large)
  const peak=memory.linearBytes
  assert.deepEqual(r.updateView(small).rgba,expected)
  assert.equal(r.trimIndexed(base-1),0)
  assert.equal(memory.linearBytes,peak)
  const fail=t.mock.method(WebAssembly,'Instance',function(){throw Error('refused replacement')})
  try{assert.throws(()=>r.trimIndexed(),/refused replacement/)}
  finally{fail.mock.restore()}
  assert.equal(r.updateView(small).uploadCalls,0)
  assert.equal(r.trimIndexed(base),peak-base)
  assert.equal(memory.linearBytes,base)
  assert.equal(r.nextChange(small),peer.nextChange(small))
  const resumed=r.updateView(small)
  assert.equal(resumed.uploadPixels,137*55)
  assert.deepEqual(resumed.rgba,expected)
  assert.ok(memory.linearBytes<=base+2*65536)
  const end={...large,sample:2n**64n-1n}
  assert.deepEqual(r.draw(end),peer.draw(end))
  assert.equal(memory.linearBytes,peak)
  assert.equal(r.trimIndexed(),peak-base)
  assert.equal(r.trimIndexed(),0)
  assert.deepEqual(r.draw(small),expected)
  r.close()
  assert.throws(()=>r.trimIndexed(),/closed/)
  peer.close();scene.close()
})

test('layered trim isolates views and preserves live ground, clocks and pending edits',async t=>{
  const {strips}=await import('./layer-fixture.mjs')
  const width=259,height=131
  const ground=new Uint8Array(width*height*4).fill(255)
  const wire=strips({width,height,spots:37})
  const scene=await open(wire,{life,ground,patches:'auto',limits:{maxPixels:3440*1440}})
  const ref=await open(wire,{life,ground})
  const a=await scene.createRenderer(),b=await scene.createRenderer(),oracle=await ref.createRenderer()
  const base=scene.info.memory.linearBytes
  const q={outputWidth:3440,outputHeight:1440,sample:1n}
  const small={outputWidth:width,outputHeight:height,sample:27n,hidden:['clock-0']}
  const initial=b.updateView(small).rgba.slice()
  a.updateView(q)
  const peak=scene.info.memory.linearBytes
  assert.ok(peak-base>18000000)
  assert.equal(a.reclaimableBytes,peak-base)
  assert.equal(a.trimScratch(base-1),0)
  assert.equal(a.updateView(q).uploadCalls,0)
  const edit={x:0,y:0,width:16,height:16}
  const pixels=new Uint8Array(16*16*4).fill(255)
  for(let i=0;i<pixels.length;i+=4)pixels[i]=19
  for(const view of [a,oracle])view.updateGround(edit,pixels)
  const fault=t.mock.method(WebAssembly.Memory.prototype,'grow',()=>{throw RangeError('interrupted')})
  try{assert.throws(()=>a.trimScratch(),/interrupted/)}
  finally{fault.mock.restore()}
  assert.equal(scene.info.memory.linearBytes,peak)
  assert.deepEqual(a.updateView(small).rgba,oracle.draw(small))
  for(const view of [a,oracle])view.updateGround({...edit,x:42},pixels)
  assert.equal(a.trimScratch(base),peak-base)
  assert.equal(a.reclaimableBytes,0)
  assert.equal(a.trimScratch(),0)
  const patch=a.updateView(small)
  assert.ok(patch.fullUpload)
  assert.deepEqual(patch.rgba,oracle.draw(small))
  assert.notDeepEqual(patch.rgba,initial)
  assert.deepEqual(b.updateView(small).rgba,initial)
  assert.equal(b.updateView(small).uploadCalls,0)
  assert.equal(a.spanSource().groundPatch(1).x,42)
  for(const r of [{...small,hidden:[],phases:{'clock-0':[7,11]}},
    {...small,palette:[0xff010203,0xff123456,0xff889900,0xff112233]},q]){
    assert.deepEqual(a.updateView(r).rgba,oracle.draw(r))
    assert.equal(a.nextChange(r),oracle.nextChange(r))
  }
  for(const view of [a,b,oracle])view.close()
  scene.close();ref.close()
})

test('cold playback cancels and retries without losing edits or disturbing another view',async t=>{
  const ground=new Uint8Array(96*48*4).fill(255)
  const {strips}=await import('./layer-fixture.mjs')
  const scene=await open(strips({width:96,height:48}),{life,ground,patches:'auto',limits:{maxPixels:3440*1440}})
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  const request={sample:617n,phases:{'clock-0':[2,5]},hidden:['clock-0'],outputWidth:137,outputHeight:55}
  const sibling=b.updateView(request).rgba.slice()
  a.setGround(new Uint8Array(ground.length).fill(255))
  const edit={x:0,y:0,width:96,height:48}
  const pixels=ground.slice()
  for(let i=0;i<pixels.length;i+=4)pixels[i]=0
  a.updateGround(edit,pixels)
  const expected=a.updateView(request).rgba.slice()
  assert.notDeepEqual(expected,sibling)
  const events=a.events(request),deadline=a.nextChange(request),source=a.spanSource()
  const bytes=a.memory.linearBytes
  assert.equal(a.suspend(),bytes)
  assert.ok(a.suspended)
  assert.throws(()=>a.draw(request),/suspended/)
  assert.throws(()=>a.suspend(),/suspended/)
  assert.equal(b.updateView(request).uploadCalls,0)
  const controller=new AbortController()
  const pending=a.resume({signal:controller.signal})
  controller.abort()
  await assert.rejects(a.resume(),/progress/)
  await assert.rejects(pending,{name:'AbortError'})
  assert.ok(a.suspended)
  await assert.rejects(a.resume({signal:controller.signal}),{name:'AbortError'})
  const fail=t.mock.method(WebAssembly,'instantiate',async()=>{throw Error('restore failed')})
  try{await assert.rejects(a.resume(),/restore failed/)}
  finally{fail.mock.restore()}
  assert.ok(a.suspended)
  await a.resume()
  assert.equal(a.suspended,false)
  assert.equal(source.groundPatch(2),null)
  assert.deepEqual(source.groundPatch(0).data,pixels)
  const restored=a.updateView(request)
  assert.ok(restored.fullUpload)
  assert.deepEqual(restored.rgba,expected)
  assert.deepEqual(a.events(request),events)
  assert.equal(a.nextChange(request),deadline)
  assert.deepEqual(b.updateView(request).rgba,sibling)
  a.suspend()
  const late=a.resume()
  a.close()
  await assert.rejects(late,/closed/)
  await assert.rejects(a.resume(),/closed/)
  b.close();scene.close()
})

test('compressed indexed resume can stop between gzip chunks and retry from the private edition',async t=>{
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const wire=readFileSync(new URL('../experiments/longform/demo.qfp.gz',import.meta.url))
  const scene=await open(wire,{indexed,indexedScratch:'adaptive',patches:'auto',limits:{maxPixels:3440*1440}})
  const r=await scene.createRenderer()
  const q={sample:(1n<<64n)-1n,outputWidth:137,outputHeight:55}
  const expected=r.updateView(q).rgba.slice()
  wire.fill(0)
  r.suspend()
  const controller=new AbortController()
  const proto=ReadableStreamDefaultReader.prototype,read=proto.read
  let reads=0
  const stop=t.mock.method(proto,'read',async function(...args){
    const chunk=await read.apply(this,args)
    if(++reads===3)controller.abort()
    return chunk
  })
  try{
    await assert.rejects(r.resume({signal:controller.signal}),{name:'AbortError'})
    assert.equal(reads,3)
  }finally{stop.mock.restore()}
  assert.ok(r.suspended)
  await r.resume()
  assert.deepEqual(r.updateView(q).rgba,expected)
  r.close();scene.close()
})

test('private layered views stream from one immutable wire snapshot on every reopen',async()=>{
  const wire=input.slice()
  const scene=await open(wire,{life,privateRenderer:true})
  assert.equal(scene.info.retainedSourceBytes,wire.length)
  assert.ok(scene.info.retainedSourceBytes<scene.info.memory.programBytes)
  wire.fill(0)
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  const q={sample:617n,phases:{turn:[2,5]}}
  const pixels=a.draw(q).slice()
  const events=a.events(q)
  a.suspend()
  const controller=new AbortController()
  const pending=a.resume({signal:controller.signal})
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(a.suspended,true)
  await a.resume()
  assert.deepEqual(a.draw(q),pixels)
  assert.deepEqual(b.draw(q),pixels)
  assert.deepEqual(a.events(q),events)
  a.close();b.close();scene.close()
})

test('private layered streaming checks the envelope, world and trailer before exposing a view',async()=>{
  const gz=file('programs/north-mole.qfp.gz')
  let loaded=false
  const options={privateRenderer:true,life:()=>{loaded=true;return life}}
  await assert.rejects(open(gz,{...options,limits:{maxDecodedBytes:6259}}),/decoded size/)
  assert.equal(loaded,false)
  await assert.rejects(open(gz,{...options,limits:{maxWidth:95}}),/World exceeds/)
  assert.ok(loaded)
  const corrupt=Buffer.from(gz)
  corrupt[corrupt.length-8]^=1
  await assert.rejects(open(corrupt,options))
})

test('private CPU decoder memory ceiling applies during open, growth and replay',async t=>{
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const wire=readFileSync(new URL('../experiments/longform/demo.qfp.gz',import.meta.url))
  const seen=[]
  const instantiate=WebAssembly.instantiate
  t.mock.method(WebAssembly,'instantiate',async(...args)=>{
    const v=await instantiate(...args)
    seen.push(v.instance.exports.memory)
    return v
  })
  for(const bytes of [input,wire]){
    const options={life,indexed,privateRenderer:true,indexedScratch:'adaptive'}
    const ref=await open(bytes,options)
    const max=ref.info.memory.maxLinearBytes
    const expected=(await ref.createRenderer()).draw({sample:617n}).slice()
    ref.close()
    const limited=maxLinearBytes=>open(bytes,{...options,limits:{maxLinearBytes}})
    seen.length=0
    await assert.rejects(limited(17*65536-1),{code:'PP_WORK_LIMIT'})
    assert.equal(seen.length,0)
    await assert.rejects(limited(17*65536),{code:'PP_WORK_LIMIT'})
    assert.equal(seen.length,1)
    assert.equal(seen[0].buffer.byteLength,17*65536)
    assert.throws(()=>seen[0].grow(1),RangeError)
    await assert.rejects(limited(max-1),{code:'PP_WORK_LIMIT'})
    seen.length=0
    const scene=await limited(max)
    const r=await scene.createRenderer()
    for(let i=0;i<2;i++){
      if(i){r.suspend();await r.resume()}
      assert.deepEqual(r.draw({sample:617n}),expected)
      assert.equal(seen.length,i+1)
      const mem=seen[i]
      assert.throws(()=>mem.grow((max-mem.buffer.byteLength)/65536+1),RangeError)
    }
    r.close();scene.close()
  }
})

test('decoder ceilings fail closed on unknown memory layouts and unsupported configurations',async()=>{
  const limits={maxLinearBytes:128*65536}
  await assert.rejects(open(input,{life,limits}),/requires private CPU/)
  await assert.rejects(open(input,{life,indexedScanout:()=>{},privateRenderer:true,limits}),/requires private CPU/)
  for(const section of [[5,3,1,0,18],[5,4,1,1,17,30],[1,128]]){
    const unknown=Uint8Array.of(0,97,115,109,1,0,0,0,...section)
    await assert.rejects(open(input,{life:unknown,privateRenderer:true,limits}),/decoder (memory layout|section)/)
  }
  const scene=await open(input,{life,privateRenderer:true,limits})
  assert.ok(scene.info.memory.linearBytes<=limits.maxLinearBytes)
  scene.close()
})

test('large layered decode yields across gzip, indexing and admission without changing playback',async()=>{
  const {pattern}=await import('./layer-fixture.mjs')
  const {gzipSync}=await import('node:zlib')
  const raw=pattern(2),gzip=gzipSync(raw)
  const ref=await open(raw,{life})
  const expected=(await ref.createRenderer()).draw({sample:987654321n}).slice()
  ref.close()
  for(const [input,privateRenderer] of [[raw,true],[gzip,true],[gzip,false]]){
    let visits=0
    const scene=await open(input,{life,privateRenderer,yieldValidation:async()=>{visits++}})
    if(input===raw)assert.equal(visits,3)
    else assert.ok(visits>3,'gzip should yield during expansion')
    const view=await scene.createRenderer()
    assert.deepEqual(view.draw({sample:987654321n}),expected)
    scene.close()
    // Stop in the decoder and verify that no later continuation ran.
    for(const stop of new Set([1,visits-2,visits-1,visits])){
      let calls=0
      await assert.rejects(open(input,{life,privateRenderer,yieldValidation:async()=>{
        if(++calls===stop)throw Error('host cancelled')
      }}),/host cancelled/)
      assert.equal(calls,stop)
    }
  }
})

test('private restore can cancel at cooperative boundaries and retry without changing requests',async()=>{
  const {pattern}=await import('./layer-fixture.mjs')
  const {gzipSync}=await import('node:zlib')
  const {openEdition}=await import('./request.mjs')
  const indexed=readFileSync(new URL('../web/runtime.wasm',import.meta.url))
  const raw=pattern(2)
  const {gunzipSync}=await import('node:zlib')
  const light=readFileSync(new URL('../experiments/longform/demo.qfp.gz',import.meta.url))
  for(const src of [raw,gzipSync(raw),light,gunzipSync(light)]){
    const scene=await openEdition(src,{life,indexed,privateRenderer:true})
    const view=await scene.createRenderer()
    const q={sample:(1n<<64n)-1n,outputWidth:127,outputHeight:69}
    const record=scene.save(q),pixels=view.draw(q).slice()
    view.suspend()
    let count=0
    await view.resume({yieldValidation:async()=>{count++}})
    assert.ok(count>=2,'Expected scheduling around indexing')
    assert.deepEqual(view.draw(scene.restore(record)),pixels)
    for(const stop of [1,count]){
      view.suspend()
      const controller=new AbortController()
      let calls=0
      await assert.rejects(view.resume({signal:controller.signal,yieldValidation:async()=>{
        if(++calls===stop)controller.abort()
      }}),{name:'AbortError'})
      assert.equal(calls,stop)
      assert.ok(view.suspended)
      await view.resume()
      assert.deepEqual(view.draw(scene.restore(record)),pixels)
    }
    view.close()
    scene.close()
  }
})

test('speed and size Blood builds agree across indexed canvas ownership and scratch changes',async()=>{
  const read=name=>readFileSync(new URL('../'+name,import.meta.url))
  const indexed=read('web/runtime-fast.wasm'),compact=read('web/runtime.wasm')
  const names=bytes=>WebAssembly.Module.exports(new WebAssembly.Module(bytes)).map(e=>[e.name,e.kind]).sort()
  assert.deepEqual(names(indexed),names(compact))
  const previous=globalThis.ImageData
  globalThis.ImageData=class{
    constructor(data,width,height){
      assert.equal(data.byteLength,4*width*height)
      Object.assign(this,{data,width,height})
    }
  }
  try{
    for(const wire of [file('packs/north-mole.qfp.gz'),read('experiments/longform/demo.qfp.gz')]){
      const normal=await open(wire,{indexed:compact})
      const fast=await open(wire,{indexed,privateRenderer:true,indexedScratch:'adaptive'})
      let allocations=0,paint
      const canvas={getContext:()=>({
        createImageData(w,h){allocations++;return new ImageData(new Uint8ClampedArray(4*w*h),w,h)},
        putImageData(image){paint=Buffer.from(image.data)}
      })}
      const view=await fast.createRenderer({canvas,indexedCanvasOnly:true})
      const ref=await normal.createRenderer()
      for(const [w,h,t] of [[335,140,617n],[1720,720,0n],[1720,720,1n],[1720,720,2n**64n-1n],[161,81,33n]]){
        const request={outputWidth:w,outputHeight:h,sample:t}
        canvas.width=w
        canvas.height=h
        const expected=Buffer.from(ref.draw(request))
        const before=allocations
        paint=null
        assert.equal(view.draw(request),undefined)
        if(w===1720)assert.equal(allocations,before)
        assert.ok(expected.equals(paint))
        assert.equal(view.nextChange(request),ref.nextChange(request))
        const dst=new Uint8Array(4*w*h)
        assert.equal(view.draw(request,dst),dst)
        assert.ok(expected.equals(dst)&&expected.equals(paint))
        if(t===0n)assert.ok(view.trimScratch()>0)
        if(t===1n){view.suspend();await view.resume()}
      }
      view.close();ref.close();fast.close();normal.close()
    }
  }finally{
    if(previous===undefined)delete globalThis.ImageData
    else globalThis.ImageData=previous
  }
})

test('reserving a grid enforces limits and leaves indexed and layered playback retryable',async t=>{
  const indexed=readFileSync(new URL('../web/runtime-fast.wasm',import.meta.url))
  const {pattern}=await import('./layer-fixture.mjs')
  for(const [name,wire] of [['indexed',file('packs/north-mole.qfp.gz')],['layers',pattern(1)]]){
    const scene=await open(wire,{life,indexed,privateRenderer:true,indexedScratch:'adaptive',
      limits:{maxPixels:640*360},patches:'auto'})
    const r=await scene.createRenderer()
    const small={sample:9n,outputWidth:96,outputHeight:48}
    const large={sample:617n,outputWidth:640,outputHeight:360}
    const initial=r.updateView(small).rgba.slice()
    const before=r.memory.linearBytes
    const wake=r.nextChange(small)
    for(const bad of [{...large,outputWidth:641},{...large,viewport:{x:-1}},{...large,outputHeight:0}])
      assert.throws(()=>r.reserveView(bad,true),/viewport or output/)
    assert.equal(r.memory.linearBytes,before)
    const fault=t.mock.method(WebAssembly.Memory.prototype,'grow',()=>{throw RangeError('at capacity')})
    try{assert.throws(()=>r.reserveView(large,true),{code:'PP_WORK_LIMIT'})}
    finally{fault.mock.restore()}
    assert.equal(r.memory.linearBytes,before)
    assert.equal(r.nextChange(small),wake)
    assert.deepEqual(r.updateView(small).rgba,initial)
    r.reserveView(large,true)
    const peak=r.memory.linearBytes
    assert.ok(peak>before&&peak<=r.memory.maxLinearBytes,name)
    assert.deepEqual(r.updateView(small).rgba,initial)
    const expanded=r.updateView(large).rgba.slice()
    assert.equal(r.memory.linearBytes,peak)
    assert.deepEqual(r.draw(large),expanded)
    r.suspend()
    assert.throws(()=>r.reserveView(large,true),/suspended/)
    await r.resume()
    r.reserveView(large,true)
    assert.deepEqual(r.updateView(large).rgba,expanded)
    r.close()
    assert.throws(()=>r.reserveView(large,true),/closed/)
    scene.close()
  }
})
