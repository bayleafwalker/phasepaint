import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openEdition} from './request.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const indexed=read('../web/runtime-fast.wasm')
const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
// Row-unique plate, two translucent sprites spanning multiple strips,
// and overlapping reads from a different row outside the crop.
function crossing(){
  const plate=Uint32Array.from({length:1720*720},(_,i)=>0xff000000+i)
  const sprite=words(8,19,...Array.from({length:152},(_,i)=>0x90ee1100+i))
  const commands=Array.from({length:384},(_,i)=>i%2?
    words(2,0,15,10,199,0,17,7,120):words(0))
  const offset=1720*16+12
  const lift=words(0x5446494c,2,2,...Array(384).fill(-1720*15),...Array(384).fill(0),
    offset,15,0,offset,10,1)
  return Buffer.concat([words(0x31504651,1720,720,384,0,1),Buffer.from(plate.buffer),sprite,...commands,lift])
}
const wire=crossing()
const limits={maxGridPixels:62,maxGridStrips:24,maxPixels:65536}
test('strip budgets reject missing rows and excessive work before drawing',async()=>{
  for(const maxGridStrips of [0,null,1.1,65])
    await assert.rejects(openEdition(wire,{indexed,limits:{...limits,maxGridStrips}}),/strips/)
  await assert.rejects(openEdition(wire,{indexed,limits:{maxGridStrips:2}}),/strips/)
  await assert.rejects(openEdition(wire,{indexed,limits:{...limits,maxSpans:47}}),/draw budget/)
  const scene=await openEdition(wire,{indexed,limits:{...limits,maxSpans:48}})
  const r=await scene.createRenderer()
  const q={outputWidth:31,outputHeight:48}
  assert.equal(scene.preflightPlayback(q).gridStrips,24)
  for(const bad of [{...q,outputWidth:63},{...q,outputHeight:49}]){
    const target=new Uint8Array(4*bad.outputWidth*bad.outputHeight).fill(13)
    for(const action of [()=>r.draw(bad,target),()=>r.nextChange(bad),()=>scene.preflight(bad)])
      assert.throws(action,{code:'PP_WORK_LIMIT'})
    assert.ok(target.every(v=>v===13))
  }
  r.close();scene.close()
})

test('global strip centres match full Blood across off-camera reads, sprite edges and magnification',async()=>{
  const ref=await openEdition(wire,{indexed})
  const full=await ref.createRenderer()
  const scene=await openEdition(wire,{indexed,limits,patches:'view'})
  const r=await scene.createRenderer(),peer=await scene.createRenderer()
  assert.equal(scene.info.memory.surfaceBytes,12*62)
  const initial=r.memory.linearBytes
  const viewport={x:11,y:7,width:31,height:23}
  const sizes=[[31,23],[23,19],[91,107],[19,117],[107,19],[3,2],[31,23]]
  let prior,last
  for(const [outputWidth,outputHeight] of sizes){
    for(const sample of [0n,1n,1n,2n,2n**64n-1n]){
      const q={viewport,outputWidth,outputHeight,sample}
      // Sample the complete original plate independently of q_strip.
      const plate=Buffer.from(full.draw({sample}))
      const expected=Buffer.alloc(outputWidth*outputHeight*4)
      for(let y=0;y<outputHeight;y++)for(let x=0;x<outputWidth;x++){
        const sx=viewport.x+Math.floor((x+.5)*viewport.width/outputWidth)
        const sy=viewport.y+Math.floor((y+.5)*viewport.height/outputHeight)
        expected.writeUInt32LE(plate.readUInt32LE(4*(1720*sy+sx)),4*(y*outputWidth+x))
      }
      assert.ok(expected.equals(Buffer.from(full.draw(q))))
      if(sample===0n&&outputWidth===31)assert.equal(expected.readUInt32LE((9*31+1)*4),0xff000000+1720+12)
      const target=new Uint8Array(expected.length+2).fill(17)
      peer.draw(q,target.subarray(1))
      assert.equal(target.at(-1),17)
      assert.ok(expected.equals(target.subarray(1,-1)))
      assert.equal(peer.nextChange(q),full.nextChange(q))
      const patch=r.patch(q)
      assert.ok(expected.equals(Buffer.from(patch.rgba)))
      const mask=new Uint32Array(patch.columns*patch.rows)
      if(last!==outputWidth)mask.fill(1)
      else for(let j=0;j<expected.length;j+=4){
        if(expected.readUInt32LE(j)!==prior.readUInt32LE(j)){
          const i=j/4
          mask[(Math.floor(i/outputWidth)>>3)*patch.columns+((i%outputWidth)>>3)]=1
        }
      }
      assert.deepEqual(patch.blocks,mask)
      prior=expected
      last=outputWidth
    }
  }
  assert.equal(r.memory.linearBytes,initial)
  for(const item of [peer,r,scene,full,ref])item.close()
})

test('range pruning keeps inclusive row edges, command order and last partial batch deadlines',async()=>{
  // 127 complete batches of 17 and a final one-command batch.
  const plate=Uint32Array.from({length:1720*720},(_,i)=>0xff000000+i)
  const runs=[]
  for(let i=0;i<2159;i++){
    const row=i===0?719:i===1?0:i===2?358:10+(i%300)
    runs.push(row*1720+9,1,0)
  }
  runs.push(358*1720+9,1,1)
  const wire=Buffer.concat([words(0x31504651,1720,720,384,0,0),Buffer.from(plate.buffer),
    words(...Array(384).fill(0),0x5446494c,2,runs.length/3,...Array(384).fill(1),
      ...Array.from({length:384},(_,i)=>i<7?-2:0),...runs)])
  const scene=await openEdition(wire,{indexed,limits:{maxGridPixels:1,maxGridStrips:4}})
  const r=await scene.createRenderer()
  for(const [y,height] of [[0,1],[719,1],[355,4],[358,4],[360,1]]){
    for(const sample of [0n,6n,7n,383n]){
      const q={viewport:{x:9,y,width:1,height},outputWidth:1,outputHeight:height,sample}
      const pixels=Buffer.from(r.draw(q))
      for(let j=0;j<height;j++){
        const row=y+j
        const shift=row===358&&sample<7n?-2:[0,358,719].includes(row)?1:0
        assert.equal(pixels.readUInt32LE(4*j),plate[row*1720+9+shift])
      }
      const moving=y<=358&&358<y+height
      assert.equal(r.nextChange(q),moving?(sample<7n?7n:384n):null)
    }
  }
  r.close()
  scene.close()
})
