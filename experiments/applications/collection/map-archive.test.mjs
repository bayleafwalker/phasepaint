import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {gunzipSync,gzipSync} from 'node:zlib'
import {timeline,serializeShot} from '../../../studio/spatial/shots.mjs'
import {checkProject} from './map-archive.mjs'

const here=name=>fileURLToPath(new URL(name,import.meta.url))
const run=(bin,args,env=process.env)=>spawnSync(bin,args,{encoding:'utf8',env,timeout:120000})
function ok(r){
  assert.ifError(r.error)
  assert.equal(r.status,0,r.stderr)
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')

test('project inventory rejects unsafe surface ids, unknown names and invalid data',async()=>{
  const entry=(name,text)=>({name,sha256:digest(text),data:Buffer.from(text).toString('base64')})
  const base=entry('maps.json','{"version":1,"sway":null}')
  const bad=entry('spatial.json','{"surfaces":[{"id":"../x"}]}')
  await assert.rejects(checkProject({files:[base,bad]}),/surface name/)
  await assert.rejects(checkProject({files:[base,entry('../x','x')]}),/Unexpected/)
  await assert.rejects(checkProject({files:[base,base]}),/Invalid map asset/)
  await assert.rejects(checkProject({files:[{...base,data:'bad'}]}),/Damaged/)
})

test('camera, editor corrections and named shot survive loss of working files',
  {skip:!process.env.PLAYER||!process.env.PY},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-recover-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const p=name=>join(dir,name)
  const py=(...args)=>ok(run(process.env.PY,args))
  const node=(file,...args)=>ok(run(process.execPath,[here(file),...args]))
  const archive=(...args)=>run(process.execPath,[here('archive.mjs'),...args])
  const stage=p('dusk/stage'),camera=here('../../../studio/spatial/camera.py')
  node('deliver.mjs','build',p('edition'),'144',here('../../living/scene.json'))
  py(here('../../../studio/spatial/example.py'),p('dusk'))
  // Simulate reopening in Map room, then protect one pixel in one map.
  py('-c',`import sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import editor
folder=Path(sys.argv[2])
s=editor.start([folder],77,None,None)
m=editor.decode(s["edits"]["depth"]).copy()
m[1:]=0
s["edits"]["depth"]=editor.encode(m)
editor.write(s,folder)`,here('../../../studio/maps'),stage)
  py(camera,'fill',stage,'--plate',p('dusk/rear.png'))
  py(camera,'live',stage,p('camera'),'--weather','snow','--views','3','--frames','3')
  const spec=JSON.parse(readFileSync(p('camera/camera.json')))
  const tour=timeline([
    {slot:0,x:12,y:14,zoom:1,t:1,ms:60000,curve:'ease',time:'run'},
    {slot:2,x:118,y:44,zoom:4,t:2,ms:6000,curve:'linear',time:'toNext'}
  ],spec)
  const shot=await serializeShot(tour,32768,spec)
  writeFileSync(p('shot'),shot)
  const originals=new Map(readdirSync(stage).map(name=>[name,readFileSync(join(stage,name))]))
  writeFileSync(join(stage,'private.png'),'unrelated')
  ok(archive('save',p('edition'),p('maps.ppa'),'--maps',stage))
  ok(archive('restore',p('maps.ppa'),p('maps-only')))
  assert(!existsSync(p('maps-only/camera')))
  assert(readFileSync(p('maps-only/work/maps/backing.json')).equals(originals.get('backing.json')))
  assert.match(archive('save',p('edition'),p('stale'),'--shot',p('shot')).stderr,/Use --maps/)
  const opts=['--maps',stage,'--camera',p('camera'),'--shot',p('shot')]
  ok(archive('save',p('edition'),p('studio.ppa'),...opts))
  const data=readFileSync(p('studio.ppa'))
  assert.equal(data.subarray(0,4).toString(),'PPA2')
  const doc=JSON.parse(gunzipSync(data.subarray(68)))
  const tamper=(key,fn,pattern,mode='recover-work')=>{
    const v=structuredClone(doc)
    fn(v)
    const b=Buffer.from(JSON.stringify(v))
    writeFileSync(p(key),Buffer.concat([Buffer.from('PPA2'+digest(b)),gzipSync(b)]))
    const result=archive(mode,p(key),p('failed'))
    assert.notEqual(result.status,0)
    assert.match(result.stderr,pattern)
    assert(!existsSync(p('failed')))
  }
  tamper('hash',v=>{v.project.files[0].sha256='bad'},/Damaged/)
  tamper('binding',v=>{v.project.camera.inputs['lamp.png']='bad'},/revisions differ/)
  tamper('viewer',v=>{v.project.camera.viewer='f'.repeat(64)},/Rebuilt camera differs/,'restore')
  tamper('unsafe',v=>{v.sources[0].scene.id='../outside'},/slug/)
  writeFileSync(p('truncated'),data.subarray(0,-8))
  assert.notEqual(archive('restore',p('truncated'),p('failed')).status,0)
  assert(!existsSync(p('failed')))
  writeFileSync(p('shot'),await serializeShot(tour,0,{...spec,pack:'x'}))
  assert.match(archive('save',p('edition'),p('stale'),...opts).stderr,/matching camera/)
  writeFileSync(join(stage,'depth.png'),'changed')
  assert.match(archive('save',p('edition'),p('stale'),...opts.slice(0,4)).stderr,/revisions differ/)
  assert(!existsSync(p('stale')))
  for(const name of ['dusk','edition','camera','shot'])rmSync(p(name),{recursive:true})
  ok(run(process.execPath,[here('archive.mjs'),'recover-work',p('studio.ppa'),p('only')],
    {...process.env,PY:p('absent'),PLAYER:p('absent')}))
  assert(!existsSync(p('only/camera')))
  ok(archive('restore',p('studio.ppa'),p('restored')))
  for(const root of ['only','restored']){
    const folder=p(root+'/work/maps')
    assert.deepEqual(readdirSync(folder).sort(),[...originals.keys()].sort())
    for(const [name,bytes] of originals)assert(readFileSync(join(folder,name)).equals(bytes))
    assert.equal(readFileSync(p(root+'/work/camera/shot.json'),'utf8'),shot)
  }
  assert.equal(digest(readFileSync(p('restored/camera/demo.qfp.gz'))),spec.pack)
  assert.equal(digest(readFileSync(p('restored/camera/index.html'))),spec.viewer)
  if(process.env.CHROME)node('check-recovery.mjs',p('restored'))
})
