// Build an offline reader with embedded native witnesses. The receiving
// device needs only a browser. The generated page makes no network requests.
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {openEdition} from './request.mjs'
import {offline} from './offline.mjs'
import assert from 'node:assert/strict'

export function fixtures(root){
  execFileSync('python3',['-B','-c',`
import gzip,sys
from pathlib import Path
sys.path.insert(0,'blood-native/transport')
from lfd import transform
Path(sys.argv[1]).write_bytes(transform(gzip.decompress(Path('experiments/living/lifeblood/programs/north-mole.qfp.gz').read_bytes())))
`,join(root,'sample.lfd')])
  execFileSync(process.execPath,['sdk/native/check-package.mjs',root])
}

export async function portableCheck(root,reader='sdk/native/out/mole',armReader=process.env.PP_ARM_READER){
  const files=[]
  for(const name of ['qfp1','qfp2','pn','lfd','lfb']){
    const path=ext=>join(root,name+ext)
    const views=[]
    const requests=['-18446744073709551615.pr','-288.pr','-97.resume','-1.resume']
      .map(suffix=>[suffix,137,55])
    if(name==='pn'){
      // Cross the waterline, zoom into the reflection alone, then
      // revisit the original camera after a one-pixel destination.
      const scene=await openEdition(readFileSync(path('.pp')))
      try{
        for(const [suffix,x,y,width,height,outputWidth,outputHeight] of [
          ['-shore.pr',23921,17517,10239,4319,193,81],
          ['-reflection.pr',26941,18619,127,83,199,131],
          ['-single.pr',68799,28799,1,1,1,1]
        ]){
          writeFileSync(path(suffix),scene.save({sample:2n**64n-1n,
            viewport:{x,y,width,height},outputWidth,outputHeight,phases:{boat:[1,3]}}))
          requests.push([suffix,outputWidth,outputHeight])
        }
        requests.push(requests[0])
      }finally{scene.close()}
    }
    for(const [suffix,width,height] of requests){
      const record=path(suffix)
      const {status,stdout,stderr,error}=spawnSync(reader,[path('.pp'),'--request',record])
      if(error)throw error
      assert.equal(status,0,stderr.toString())
      assert.equal(stdout.length,width*height*4,'Native frame length')
      if(armReader){
        const arm=spawnSync('qemu-aarch64',[armReader,path('.pp'),'--request',record])
        if(arm.error)throw arm.error
        assert.equal(arm.status,0,arm.stderr.toString())
        assert.ok(arm.stdout.equals(stdout),'ARM64 pixel mismatch '+name+suffix)
        assert.ok(arm.stderr.equals(stderr),'ARM64 event mismatch '+name+suffix)
      }
      const reference=spawnSync('python3',['-B','sdk/independent/request.py',path('.pp'),record,'--with-events'])
      if(reference.error)throw reference.error
      assert.equal(reference.status,0,reference.stderr.toString())
      assert.ok(reference.stdout.equals(stdout),'Python pixel mismatch '+name+suffix)
      assert.ok(reference.stderr.equals(stderr),'Python event mismatch '+name+suffix)
      views.push({width,height,request:readFileSync(record,'base64'),pixels:stdout.toString('base64'),events:stderr.toString()})
    }
    files.push({name,painting:readFileSync(path('.pp'),'base64'),views})
  }
  // Encode the whole fixture set so event names never enter HTML as markup.
  const data=Buffer.from(JSON.stringify(files)).toString('base64')
  const template=await offline()
  const end=template.lastIndexOf('</script>')
  assert.ok(end>0)
  return template.slice(0,end).replace('</h1>','</h1><p id="qualification" role="status">Waiting for the offline reader to start…</p>')+
    '\nawait ('+runChecks.toString()+")('"+data+"')\n"+template.slice(end)
}

// Runs inside the generated reader module, using the same file loader,
// camera restore, canvas and event queries as an interactive visitor.
async function runChecks(encoded){
  const status=$('qualification')
  let count=0,current=''
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
  try{
    for(const file of JSON.parse(new TextDecoder().decode(unpack(encoded)))){
      const blob=new Blob([unpack(file.painting)])
      for(const [i,view] of file.views.entries()){
        current=file.name+' view '+(i+1)
        const record=unpack(view.request)
        if(i===0)await load($('painting'),blob,record)
        else await load($('view'),new Blob([record]))
        lock(true)
        if($('error').textContent)throw Error($('error').textContent)
        if(!same(scene.save(q),record))throw Error('Saved view changed')
        if(renderer.events(q).map(e=>e+'\n').join('')!==view.events)throw Error('Events differ')
        if(canvas.width!==view.width||canvas.height!==view.height)throw Error('Canvas dimensions differ')
        const actual=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
        if(!same(actual,unpack(view.pixels)))throw Error('Pixels differ')
        status.textContent='Checked '+(++count)+' views · '+current
        await new Promise(resolve=>requestAnimationFrame(resolve))
      }
    }
    status.textContent='Passed · '+count+' saved views across five formats matched native pixels and events.'
    status.dataset.result='pass'
  }catch(e){
    status.textContent='Failed · '+current+' · '+e.message
    status.dataset.result='fail'
  }finally{lock(false)}
}

if(import.meta.main){
  const output=process.argv[2]
  if(!output)throw Error('Usage: node sdk/portable-check.mjs check.html')
  const root=mkdtempSync(join(tmpdir(),'pp-kit-'))
  try{
    fixtures(root)
    writeFileSync(output,await portableCheck(root))
  }finally{rmSync(root,{recursive:true,force:true})}
}
