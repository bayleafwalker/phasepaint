import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {compileTake,compilePerformance} from './take.mjs'
import {galleryBackup,readGalleryBackup} from './gallery-backup.mjs'
import {advanceGalleryMark} from './recording-gallery.mjs'

const max=(1n<<64n)-1n
export async function auditArchive(root,keys,delta){
  const path=name=>join(root,name)
  const wire=readFileSync(path('backup.zip'))
  const {entries,position}=await readGalleryBackup(new Blob([wire]))
  const expected=advanceGalleryMark(position,delta)
  const invoke=(file,...args)=>spawnSync('python3',['-B','sdk/independent/gallery.py',path(file),...args],
    {maxBuffer:70*1024*1024})
  function ok(result){
    assert.equal(result.status,0,result.stderr?.toString())
    return result.stdout
  }
  function reject(...args){
    const result=invoke(...args)
    assert.equal(result.status,1)
    assert.equal(result.stdout.length,0)
    assert.doesNotMatch(result.stderr.toString(),/Traceback/)
  }
  for(const index of [0,18,41,wire.length-23,wire.length-1]){
    const broken=Buffer.from(wire)
    broken[index]^=1
    writeFileSync(path('invalid.zip'),broken)
    reject('invalid.zip','--render',keys[0])
  }
  reject('backup.zip','--render','missing')
  // Replace only the last recording, preserving a fully valid ZIP. The
  // requested first view must never escape a partially verified archive.
  ok(spawnSync('python3',['-B','-c',`
import pathlib, sys, zipfile
base=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(base/'backup.zip') as src, zipfile.ZipFile(base/'invalid.zip','w') as dst:
    for name in src.namelist():
        info=zipfile.ZipInfo(name)
        info.create_system=0
        info.extract_version=10
        data=src.read(name)
        if name == src.namelist()[-1]:
            data=data[:-1]+bytes([data[-1]^1])
        dst.writestr(info,data)
        info.external_attr=0
`,root]))
  reject('invalid.zip','--render',keys[0])
  assert.match(invoke('invalid.zip').stderr.toString(),/recording changed/)
  const moved=ok(invoke('backup.zip','--advance',String(delta)))
  assert.ok(moved.equals(Buffer.from(await (await galleryBackup(entries,expected)).arrayBuffer())))
  writeFileSync(path('advanced.zip'),moved)
  for(const [file,mark] of [['backup.zip',position],['advanced.zip',expected]]){
    const listing=JSON.parse(ok(invoke(file)))
    assert.deepEqual(listing.map(item=>item.key),keys)
    writeFileSync(path('archive.tg'),mark)
    for(const {key,size:[width,height]} of listing){
      const native=spawnSync(process.env.PLAYER??'sdk/native/out/mole',
        [path(key+'.pp'),'--resume-gallery',path(key+'.tk'),path('archive.tg'),key])
      const reference=ok(native),python=invoke(file,'--render',key)
      assert.equal(reference.length,width*height*4)
      assert.ok(reference.equals(ok(python)),file+' '+key)
      assert.deepEqual(python.stderr,native.stderr,key+' event membership')
      if(delta===99999n&&key==='lfb')
        assert.equal(python.stderr.toString(),file==='backup.zip'?'':'passing-light\n')
    }
  }
  console.log('Offline Python archive and native RGBA agree',keys.length*2,'frames')
  return Buffer.from(expected)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const root=mkdtempSync(join(tmpdir(),'pp-gallery-archive-'))
  try{
    fixtures(root)
    const keys=['pn','lfd','lfb','qfp2','qfp1'],entries=[]
    for(const [i,key] of keys.entries()){
      const source=readFileSync(join(root,key+'.pp'))
      const scene=await openEdition(source,{life:readFileSync('experiments/living/lifeblood/life.wasm'),
        indexed:readFileSync('web/runtime-fast.wasm')})
      const clock=scene.info.clocks[0]
      const recording={channels:[clock],frames:[0,100].map(ms=>({ms,value:()=>ms?[2,5]:[0,1]}))}
      const take=(key==='lfd'||key==='lfb')
        ?compilePerformance(scene,recording,{[clock]:clock},{outputWidth:96,outputHeight:48},
          key==='lfd'?'TD01':'TC01')
        :compileTake(scene,[{us:0,request:{outputWidth:96,outputHeight:48}},
        {us:100000,request:{outputWidth:73,outputHeight:48,sample:288n}}])
      scene.close()
      writeFileSync(join(root,key+'.tk'),take)
      entries.push({key,source,take,timeUs:i===0?max-1n:BigInt(i)})
    }
    writeFileSync(join(root,'backup.zip'),new Uint8Array(await (await galleryBackup(entries)).arrayBuffer()))
    await auditArchive(root,keys,99999n)
  }finally{rmSync(root,{recursive:true,force:true})}
}
