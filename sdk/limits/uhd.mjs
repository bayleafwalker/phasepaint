// Invoke once per print. Feed the directory containing the PT01 wire assets
// and a separate writable scratch directory for the derived sparse pairs.
import {readFileSync as read,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {edition,crc} from '../tiles/edition.mjs'
import {splitClocked,openClocked} from './clocked.mjs'
import {open} from '../core.mjs'
import {openMedia} from '../media/index.mjs'
const [src,scratch]=process.argv.slice(2)
assert(src&&scratch,'Expected print directory and scratch directory')
const life=read(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const exe=fileURLToPath(new URL('./out/uhd',import.meta.url))
const print=edition(read(join(src,'edition.pt')))
const samples=[0,1,2,3,4,5,6,7,8,9,10,11,126,127,128,129,130,131,3599,0,617,2183,3598,2n**64n-1n]
const row=1280*4,area=720*row,total=9*area
const base=print.ground?read(join(src,'ground.rgba')):null
const result={src,frames:samples.length,ground:0,lfd:0,lfb:0,clocked:0,clockedGzip:0}
if(base){
  assert.equal(base.length,total);assert.equal(crc(base),print.rgba)
  const png=read(join(src,'site','ground.png'))
  assert.equal(crc(png),print.png)
  result.ground=png.length
}
const dir=mkdtempSync(join(scratch,'sparse-'))
const hashes=[]
const digest=b=>createHash('sha256').update(b).digest('hex')
function record(times){
  assert.equal(times.length,samples.length)
  assert(times.every(v=>Number.isFinite(v)&&v>0))
  const sorted=times.slice().sort((a,b)=>a-b)
  return {first:times[0],median:sorted[12],p95:sorted[22],late60:times.filter(t=>t>1e6/60).length}
}
async function native(kind){
  const child=spawn(exe,[src,dir,kind,base?'ground':'flat',...samples].map(String),{stdio:['ignore','pipe','pipe']})
  const done=new Promise((resolve,reject)=>{
    child.once('error',reject);child.once('close',resolve)
  })
  let log='',offset=0,i=0
  child.stderr.on('data',b=>log+=b)
  const frame=Buffer.allocUnsafe(total)
  for await(const b of child.stdout){
    let pos=0
    while(pos<b.length){
      const size=Math.min(b.length-pos,total-offset)
      b.copy(frame,offset,pos,pos+size);pos+=size;offset+=size
      if(offset===total){
        const h=digest(frame)
        if(kind==='source')hashes.push(h)
        else assert.equal(h,hashes[i],kind+' '+samples[i])
        i++;offset=0
      }
    }
  }
  assert.equal(await done,0,log)
  assert.equal(offset,0);assert.equal(i,samples.length)
  const costs=log.trim().split('\n').map(Number)
  const rssKiB=costs.pop()||null
  return {...record(costs.map(v=>Math.round(v/1000))),rssKiB}
}
function rows(i,fn){
  const start=Math.floor(i/3)*area*3+(i%3)*row
  for(let y=0;y<720;y++)fn(start+3*y*row,y*row)
}
async function wasm(kind){
  const tiles=[],times=[],frame=Buffer.allocUnsafe(total)
  for(let i=0;i<9;i++){
    let ground
    if(base){
      ground=Buffer.allocUnsafe(area)
      rows(i,(a,b)=>base.copy(ground,b,a,a+row))
    }
    let renderer
    if(kind==='source'){
      const scene=await open(read(join(src,i+'.lfb')),{life,ground})
      renderer=await scene.createRenderer();scene.close()
    }else{
      const plate=await openClocked({control:read(join(dir,i+'.ctl')),group:read(join(dir,i+'.spg'))},life)
      renderer=plate.renderer({strategy:kind,ground})
    }
    tiles.push({renderer,dst:Buffer.allocUnsafe(area)})
  }
  for(const [j,sample] of samples.entries()){
    const start=performance.now()
    for(const [i,{renderer,dst}] of tiles.entries()){
      await renderer.draw({sample},dst)
      rows(i,(a,b)=>dst.copy(frame,a,b,b+row))
    }
    times.push(Math.round(1000*(performance.now()-start)))
    assert.equal(digest(frame),hashes[j],kind+' '+sample)
  }
  const metrics=record(times)
  if(kind!=='source')for(const key of ['scratchBytes','copiedBytes','hits'])
    metrics[key]=tiles.reduce((v,t)=>v+t.renderer.stats[key],0)
  for(const t of tiles)t.renderer.close()
  return metrics
}
try{
  for(const [i,entry] of print.tiles.entries()){
    const original=read(join(src,i+'.lfb')),packed=read(join(src,'site',i+'.pp'))
    assert.equal(original.length,entry.size);assert.equal(crc(original),entry.raw)
    assert.equal(crc(packed),entry.packed)
    const media=await openMedia(packed)
    const {control,group}=await splitClocked(media.bytes,life)
    const expected=await splitClocked(original,life)
    assert(Buffer.from(control).equals(expected.control)&&Buffer.from(group).equals(expected.group),
      'Transport changed clocked conversion on tile '+i)
    writeFileSync(join(dir,i+'.ctl'),control);writeFileSync(join(dir,i+'.spg'),group)
    result.lfb+=original.length;result.lfd+=packed.length
    result.clocked+=control.length+group.length
    result.clockedGzip+=gzipSync(control).length+gzipSync(group).length
  }
  for(const kind of ['source','clocked'])result['native_'+kind]=await native(kind)
  for(const kind of ['source','selected','cached'])result['wasm_'+kind]=await wasm(kind)
  console.log(JSON.stringify(result))
}finally{rmSync(dir,{recursive:true,force:true})}
