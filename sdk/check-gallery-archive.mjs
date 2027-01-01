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
import {crc} from './media/index.mjs'
import {advanceGalleryMark} from './recording-gallery.mjs'

const max=(1n<<64n)-1n
export async function auditArchive(root,keys,delta,shared=false){
  const path=name=>join(root,name)
  const wire=readFileSync(path('backup.zip'))
  const {entries,position}=await readGalleryBackup(new Blob([wire]))
  const expected=advanceGalleryMark(position,delta)
  const invoke=(file,...args)=>spawnSync('python3',['-B','sdk/independent/gallery.py',path(file),...args],
    {maxBuffer:70*1024*1024})
  const reader=process.env.PLAYER??'sdk/native/out/mole'
  const nativeBackup=(file,...args)=>spawnSync(reader,['--backup',path(file),...args],
    {maxBuffer:24*1024*1024})
  const advance=(file,us)=>spawnSync(reader,['--advance-backup',path(file),String(us)],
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
    for(const bad of [nativeBackup(args[0],args[2]),...(args[0]==='invalid.zip'?[advance(args[0],1)]:[])]){
      assert.equal(bad.status,2)
      assert.equal(bad.stdout.length,0)
    }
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
  // Same painting, distinct positions, prefix keys and a nonadjacent copy.
  // Refresh both ZIP CRCs after changing the copy, leaving TG01 untouched.
  const repeated=[{...entries[0],key:'a-',timeUs:7n},{...entries[1],key:'A',timeUs:8n},
    {...entries[0],key:'a',timeUs:9n}]
  const valid=Buffer.from(await (await galleryBackup(repeated)).arrayBuffer())
  writeFileSync(path('repeated.zip'),valid)
  assert.equal(ok(nativeBackup('repeated.zip')).toString(),'a-\t7\nA\t8\na\t9\n')
  for(const suffix of ['pp','tk']){
    const changed=Buffer.from(valid)
    const name='002-a.'+suffix
    const local=changed.indexOf(name)-30,central=changed.lastIndexOf(name)-46
    assert.ok(local>=0&&central>local)
    const start=local+30+name.length
    const bytes=changed.subarray(start,start+changed.readUInt32LE(local+18))
    bytes[bytes.length-1]^=1
    const checksum=crc(bytes)
    changed.writeUInt32LE(checksum,local+14)
    changed.writeUInt32LE(checksum,central+16)
    writeFileSync(path('invalid.zip'),changed)
    reject('invalid.zip','--render','a-')
    await assert.rejects(readGalleryBackup(new Blob([changed])),/member changed/)
  }
  const group=[...repeated,{...entries[0],key:'end',timeUs:max}]
  const compact=Buffer.from(await (await galleryBackup(group,undefined,{shared:true})).arrayBuffer())
  writeFileSync(path('compact.zip'),compact)
  assert.deepEqual(ok(nativeBackup('compact.zip','a')),ok(invoke('compact.zip','--render','a')))
  assert.ok(ok(advance('compact.zip',delta)).equals(ok(invoke('compact.zip','--advance',String(delta)))))
  // Wrong identity, self, chain and forward or missing references. Repair
  // both CRCs so rejection depends on the reference or media binding.
  for(const [name,target] of [['002-a.rf',1],['002-a.rf',2],['003-end.rf',2],['002-a.rf',3],['002-a.rf',255]]){
    const changed=Buffer.from(compact)
    const local=changed.indexOf(name)-30,central=changed.lastIndexOf(name)-46
    assert.ok(local>=0&&central>local)
    changed[local+30+name.length]=target
    const sum=crc(Uint8Array.of(target))
    changed.writeUInt32LE(sum,local+14)
    changed.writeUInt32LE(sum,central+16)
    writeFileSync(path('invalid.zip'),changed)
    reject('invalid.zip','--render','a-')
    await assert.rejects(readGalleryBackup(new Blob([changed])),/member changed|Invalid gallery backup/)
  }
  // An intact but wrong take with its own matching TG01 digest must also fail.
  const wrong=repeated.map(row=>({...row}))
  wrong[2].take=entries[1].take
  writeFileSync(path('invalid.zip'),new Uint8Array(await (await galleryBackup(wrong)).arrayBuffer()))
  reject('invalid.zip','--render','a-')
  // Compare all retained payloads, active events and deadlines, even after
  // a backward seek or a saturating addition. Only the time origin differs.
  function packets(args,times,origin){
    const input=Buffer.alloc(8*times.length)
    times.forEach((us,i)=>input.writeBigUInt64LE(us,8*i))
    const data=ok(spawnSync(reader,args,{input,maxBuffer:4*1024*1024}))
    let at=0
    const frames=times.map(us=>{
      const end=data.indexOf(10,at)
      assert.ok(end>=at)
      const [width,height,size,wake,...events]=data.toString('ascii',at,end).split(' ')
      assert.ok(BigInt(wake)===0n||BigInt(wake)>us)
      at=end+1+Number(size)
      assert.ok(at<=data.length)
      return [width,height,BigInt(wake)?BigInt(wake)-origin:0n,events,data.subarray(end+1,at)]
    })
    assert.equal(at,data.length)
    return frames
  }
  for(const {key,timeUs} of JSON.parse(ok(invoke('backup.zip')))){
    const start=BigInt(timeUs)
    const times=[0n,delta,delta,max,1n,0n]
    const absolute=times.map(t=>t>max-start?max:t+start)
    const direct=packets([path(key+'.pp'),'--take-stream',path(key+'.tk'),'4608'],absolute,start)
    const resumed=packets(['--backup-stream',path('backup.zip'),key,'4608'],times,0n)
    assert.equal(resumed[2][4].length,0)
    assert.deepEqual(resumed,direct)
  }
  const moved=ok(invoke('backup.zip','--advance',String(delta)))
  assert.ok(moved.equals(Buffer.from(await (await galleryBackup(entries,expected,{shared})).arrayBuffer())))
  const nativeMoved=ok(advance('backup.zip',delta))
  assert.ok(moved.equals(nativeMoved),'native advanced archive')
  writeFileSync(path('advanced.zip'),nativeMoved)
  for(const [file,mark] of [['backup.zip',position],['advanced.zip',expected]]){
    const listing=JSON.parse(ok(invoke(file)))
    assert.deepEqual(listing.map(item=>item.key),keys)
    assert.equal(ok(nativeBackup(file)).toString(),listing.map(m=>m.key+'\t'+m.timeUs+'\n').join(''))
    writeFileSync(path('archive.tg'),mark)
    for(const {key,size:[width,height]} of listing){
      const native=spawnSync(process.env.PLAYER??'sdk/native/out/mole',
        [path(key+'.pp'),'--resume-gallery',path(key+'.tk'),path('archive.tg'),key])
      const reference=ok(native),python=invoke(file,'--render',key)
      for(const draw of [nativeBackup(file,key),nativeBackup('backup.zip',key,file==='backup.zip'?'0':String(delta))]){
        assert.ok(reference.equals(ok(draw)),key+' direct ZIP playback')
        assert.deepEqual(draw.stderr,native.stderr)
      }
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
    // A small ZIP can hide a logical gallery over 64 MiB. Build a valid
    // table independently since the production writer rejects that input.
    const build=spawnSync('python3',['-B','-c',`
import pathlib, struct, sys, zipfile, zlib
base=pathlib.Path(sys.argv[1])
painting=(base/'qfp2.pp').read_bytes()
take=(base/'qfp2.tk').read_bytes()
count=(64<<20)//(len(painting)+len(take))+1
assert 1<count<=128
with zipfile.ZipFile(base/'backup.zip') as src:
    table=src.read('position.tg')
    row=next(table[i+64:i+144] for i in range(8,len(table)-4,144) if table[i:i+4]==b'qfp2')
pos=b'TG01'+struct.pack('<I',count)+b''.join(('%03d'%i).encode().ljust(64,bytes(1))+row for i in range(count))
with zipfile.ZipFile(base/'oversize.zip','w') as dst:
    def add(name,data):
        info=zipfile.ZipInfo(name)
        info.create_system=0
        info.extract_version=10
        dst.writestr(info,data)
        info.external_attr=0
    add('position.tg',pos+struct.pack('<I',zlib.crc32(pos)))
    for i in range(count):
        prefix='%03d-%03d.'%(i,i)
        add(prefix+('rf' if i else 'pp'),bytes(1) if i else painting)
        add(prefix+'tk',take)
`,root])
    assert.equal(build.status,0,build.stderr.toString())
    const oversized=join(root,'oversize.zip')
    await assert.rejects(readGalleryBackup(new Blob([readFileSync(oversized)])),/Invalid gallery backup/)
    const native=spawnSync(process.env.PLAYER??'sdk/native/out/mole',['--backup',oversized])
    assert.equal(native.status,2)
    assert.equal(native.stdout.length,0)
    const py=spawnSync('python3',['-B','sdk/independent/gallery.py',oversized])
    assert.equal(py.status,1)
    assert.match(py.stderr.toString(),/invalid shared painting|member bounds/)
    if(process.env.PP_BACKUP_CHECK){
      const large=Array.from({length:128},(_,i)=>({...entries[2],key:String(i).padStart(64,'0')}))
      for(const [rows,shared] of [[entries,false],[large,false],[large,true]]){
        const file=join(root,'bounds.zip')
        writeFileSync(file,new Uint8Array(await (await galleryBackup(rows,undefined,{shared})).arrayBuffer()))
        const result=spawnSync(process.env.PP_BACKUP_CHECK,[file,String(rows.length)])
        assert.equal(result.status,0,result.stderr?.toString())
        console.log('Native backup limits and failure atomicity',rows.length)
      }
    }
  }finally{rmSync(root,{recursive:true,force:true})}
}
