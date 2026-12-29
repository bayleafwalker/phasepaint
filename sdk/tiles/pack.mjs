import {manifest} from './edition.mjs'
import {readFileSync as file,writeFileSync as write} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {packMedia} from '../media/index.mjs'
import {open} from '../core.mjs'

const work=process.argv[2],site=join(work,'site')
const trail=process.argv[3]==='trail'
const clocks=trail?['mist','shower','drops','walk',...Array.from({length:16},(_,i)=>'wind-'+i),...Array.from({length:4},(_,i)=>'glint-'+i)]:['wick','torch','heart','tongue','sparks']
const life=file(join(site,'life.wasm'))
const steps=[0,179,180,199,200,224,225,239,240,299,300,3597,3598,3599,3600,3601,3602,2n**64n-1n]
const changes={}
for(let i=0;i<9;i++){
  const pp=await packMedia(file(join(work,i+'.lfd.gz')),{title:trail?'After the Rain':'The Cobalt Hour',clocks})
  write(join(site,i+'.pp'),pp)
  const scene=await open(pp,{life})
  assert.equal(scene.info.hz,60)
  assert.deepEqual(scene.info.clocks,clocks)
  const r=await scene.createRenderer()
  let first,previous
  for(const sample of steps){
    const pixels=Buffer.from(r.draw({sample}))
    if([0,3599,3600,2n**64n-1n].includes(sample)){
      const raw=spawnSync('sdk/native/out/mole',[join(work,i+'.lfb'),String(sample)],{maxBuffer:4*1024*1024})
      assert.equal(raw.status,0,raw.stderr?.toString())
      assert(pixels.equals(raw.stdout),'Native/Wasm drift at '+sample)
    }
    if(sample===0)first=pixels
    if(sample===3600)assert(pixels.equals(first))
    if([180,200,225,240,300,3598,3599,3600,3601,3602].includes(sample)){
      let delta=0
      for(let j=0;j<pixels.length;j+=4) if(pixels.readUInt32LE(j)!==previous.readUInt32LE(j))delta++
      changes[sample]=(changes[sample]||0)+delta
    }
    previous=pixels
  }
  console.log(i,pp.length)
}
console.log(changes)

const directory=manifest(
  Array.from({length:9},(_,i)=>file(join(work,i+'.lfb'))),
  Array.from({length:9},(_,i)=>file(join(site,i+'.pp'))),
  trail?file(join(work,'ground.rgba')):null,trail?file(join(site,'ground.png')):null)
for(const dir of [site,work])write(join(dir,'edition.pt'),directory)
