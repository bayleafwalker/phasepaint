// The web reader against assurance/composite/vectors.json.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openPaintingFile,remixProgram,unpackPainting} from './painting-file.mjs'

const root=new URL('../../../assurance/composite/',import.meta.url)
const answers=JSON.parse(readFileSync(new URL('vectors.json',root)))
const wasm=readFileSync(new URL('life.wasm',import.meta.url))
const dir=mkdtempSync(join(tmpdir(),'lfc-'))
test.after(()=>rmSync(dir,{recursive:true}))
execFileSync('python3',[new URL('vectors.py',root).pathname,'write',dir])
const file=name=>new Uint8Array(readFileSync(join(dir,name)))
const sha=data=>createHash('sha256').update(data).digest('hex')
const open=async name=>openPaintingFile(wasm,await unpackPainting(new Blob([file(name+'.phasepaint')])))

test('every view of every vector',async()=>{
  for(const [name,{width,height,layers,views}] of Object.entries(answers.files)){
    const art=await open(name)
    assert.deepEqual([art.width,art.height,art.hz,art.layers.length],[width,height,24,layers])
    assert.deepEqual(art.copyProgram(),file(name+'.lfc'))
    for(const {sample=0,phases,hidden=[],crop:[x,y,w,h],size:[columns,rows],rgba} of views){
      const mask=hidden.reduce((m,i)=>m|1n<<BigInt(i),0n)
      assert.equal(sha(art.view({x,y,w,h,columns,rows,sample,phases,hidden:mask})),rgba,name+' '+sample)
    }
    assert.equal(sha(art.draw(23)),views[2].rgba)
  }
})

test('a retained view repaints over the background and reports every change',async()=>{
  for(const name of ['crowd','strip']){
    const art=await open(name),{width,height}=art
    const view={x:0,y:0,width,height,w:width,h:height},shown=new Uint32Array(width*height)
    let partial=0
    for(const t of [...Array(50).keys(),7,1000003]){
      const {rgba,rects}=art.project(t,null,undefined,0n,view,null),now=new Uint32Array(rgba.buffer)
      for(let i=0;i<rects.length;i+=4)for(let y=rects[i+1];y<rects[i+1]+rects[i+3];y++)
        shown.set(now.subarray(y*width+rects[i],y*width+rects[i]+rects[i+2]),y*width+rects[i])
      if(rects.length&&rects[2]*rects[3]<width*height)partial++
      assert.deepEqual(new Uint8ClampedArray(shown.buffer),art.view({sample:t}),name+' '+t)
    }
    assert(name==='crowd'||partial>10,'the strip repaints in parts')
  }
})

test('equal evaluated poses mean an equal picture',async()=>{
  const art=await open('crowd'),seen=new Map()
  for(let t=0;t<60;t++){
    const key=art.evaluate(art.phasesAt(t)).poses.join(),now=sha(art.view({sample:t}))
    assert.equal(seen.get(key)??now,now)
    seen.set(key,now)
  }
  assert.deepEqual(art.evaluate([[-1,2],[9,7],[0,1]]),art.evaluate([[1,2],[2,7],[0,1]]))
  assert(seen.size>10)
})

test('damaged files and remixes are refused',async()=>{
  const good=file('crowd.lfc')
  for(const {why,word,value} of answers.refuse){
    const bad=good.slice()
    new DataView(bad.buffer).setUint32(4*word,value,true)
    await assert.rejects(openPaintingFile(wasm,bad),Error,why)
  }
  await assert.rejects(openPaintingFile(wasm,good.slice(0,-4)),/damaged/)
  await assert.rejects(openPaintingFile(wasm,new Uint8Array([...good,0,0,0,0])),/damaged/)
  assert.throws(()=>remixProgram(good),/cannot be remixed/)
})
