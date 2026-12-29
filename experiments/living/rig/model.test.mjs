import test from 'node:test'
import assert from 'node:assert/strict'
import {openSync,closeSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../lifeblood/program.mjs'
import {render} from '../render.mjs'
import {articulatedMask} from '../articulated.mjs'
import {contacts,convert,frames,linked,project,track} from './model.mjs'
import {dusk} from './dusk.mjs'

test('all poses, socket support and deliberate one-pixel seam drift',()=>{
  const doc=dusk(),l=doc.scene.layers.at(-2),j=l.joints[1]
  assert.deepEqual(contacts(l)[0].bare,[])
  assert.equal(contacts(l)[0].gaps[4],Math.hypot(3,3))
  j.path[4]=[0,0,0]
  assert.ok(contacts(l)[0].gaps.every(g=>g===0))
  j.path[11]=[0,-1,0]
  assert.equal(contacts(l)[0].gaps[11],1)
  j.pivot[1]++
  assert.ok(contacts(l)[0].bare.includes('bough'))
  assert.throws(()=>project(doc),/Stale/)
  project(doc,true)
  assert.deepEqual(project(JSON.parse(JSON.stringify(doc))),doc)
  j.path[11]=[0,200,0]
  assert.throws(()=>project(doc,true),/outside/)
})

test('child and parent quarter turns reflect every covered pixel',()=>{
  const scene={width:160,height:160},doc=dusk(),l=doc.scene.layers.at(-2)
  l.rect=[43,55,72,40]
  l.joints[0].pivot=[36,20]
  for(let q=0;q<16;q++){
    l.joints[0].path[0]=[1,-1,q>>2]
    l.joints[1].path[0]=[1,2,q&3]
    const mirror=linked(l,{...doc.links[0],dy:10})
    const a=articulatedMask(scene,l,0),b=articulatedMask(scene,mirror,0)
    for(let i=0;i<a.length;i++)assert.equal(a[i],b[(159-Math.floor(i/160))*160+i%160])
    const f=frames(l,0).get('lamp')
    assert.deepEqual(f.local(f.point([50,22])),[50,22])
    assert.deepEqual(f.offset(f.pin),[1,2])
    assert.equal(a[f.pin[1]*160+f.pin[0]],255)
  }
})

test('canvas tracks compensate for parent turns, null and stiffness preserve keys',()=>{
  const l=dusk().scene.layers.at(-2),j=l.joints[1]
  l.joints[0].path[0][2]=1
  const p=j.path.map(()=>null)
  const [x,y]=frames(l,0).get(j.id).pin
  p[0]=[x+4,y-2]
  assert.deepEqual(track(l,j,p,.5)[0],[-1,-2,0])
  assert.deepEqual(track(l,j,p,1)[4],j.path[4])
  assert.deepEqual(track(l,j,p,0),j.path)
  assert.throws(()=>track(l,j,[],1),/per pose/)
})

test('promoted pose preserves every source pixel',()=>{
  const scene=JSON.parse(readFileSync(new URL('../scene.json',import.meta.url)))
  const draft=structuredClone(scene)
  convert(draft,draft.layers.at(-1))
  for(let i=0;i<4;i++){
    const t={sway:[i,4],glow:[0,1]}
    assert.deepEqual(render(scene,t),render(draft,t))
  }
})

test('repaired loop in Blood native and Wasm matches source including wrap',{skip:!process.env.PLAYER},async t=>{
  const doc=dusk()
  doc.scene.layers.at(-2).joints[1].path[4]=[0,0,0]
  const {scene}=project(doc,true)
  const dir=mkdtempSync(join(tmpdir(),'rig-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(args,options={})=>{
    const r=spawnSync(process.env.PLAYER,args,{env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000,timeout:15000,...options})
    assert.equal(r.status,0,String(r.stderr))
    return r.stdout
  }
  const file=join(dir,'scene.json')
  writeFileSync(file,JSON.stringify(scene))
  const fd=openSync(file,'r')
  const bytes=run(['--compile','12'],{stdio:[fd,'pipe','pipe']})
  closeSync(fd)
  writeFileSync(join(dir,'demo.qfp.gz'),bytes)
  const p=await openProgram(readFileSync(new URL('../lifeblood/life.wasm',import.meta.url)),gunzipSync(bytes))
  for(let i=0;i<=12;i++){
    const pixels=render(scene,{wind:[i,12]})
    assert.deepEqual(p.draw(i),pixels)
    const native=run(['--seek','demo',String(i)])
    for(let y=0;y<scene.height;y++)
      assert.ok(native.subarray(y*1720*4,(y*1720+scene.width)*4).equals(Buffer.from(pixels.buffer,y*scene.width*4,scene.width*4)))
  }
})
