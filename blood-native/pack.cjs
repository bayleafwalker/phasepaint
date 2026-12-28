// Compile the authored drawing operations once. The native application only
// needs flat colour banks, pixel addresses, and sprite placement commands.
const fs=require('node:fs')
const path=require('node:path')
const {gzipSync}=require('node:zlib')
const assert=require('node:assert/strict')
const sharp=require('sharp')
const root=path.dirname(__dirname)
const W=1720,H=720,N=384
class ImageData {
  constructor(data,width,height){ Object.assign(this,{data,width,height}) }
}
const code=['wasm','scenes','palette','scene'].map(id=>fs.readFileSync(path.join(root,id+'.js'),'utf8')).join('\n')
const {compile,scenes}=new Function('ImageData','record',code+'\nbind=record;return {compile,scenes}')(ImageData,record)
function record(engine,patches) {
  assert(patches.length<=64,'Native patch count exceeds 64')
  engine.tracks=patches.map(p=>{
    engine.writes.set(p.image,p.y*W+p.x)
    const [,local,keys,ramp]=p.buffers
    const offsets=local.map(i=>(p.y+Math.floor(i/p.image.width))*W+p.x+i%p.image.width)
    const track={offsets,keys,ramps:[],steps:new Uint32Array(N)}
    const current=Buffer.from(ramp.buffer)
    p.run=phase=>{
      let slot=track.ramps.findIndex(bank=>bank.equals(current))
      if(slot<0)slot=track.ramps.push(Buffer.from(current))-1
      track.value=slot*16+(phase&15)
    }
    return track
  })
}
async function plate(input){
  const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  assert(info.width===W && info.height===H && info.channels===4,'Invalid plate dimensions')
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)assert.fail('Expected opaque plate')
  return data
}
async function bake(id){
  const base=await plate(path.join(root,id+'.png'))
  const {packed,size,tracks,sprites}=encode(id,base)
  const file=path.join(__dirname,'packs',id+'.qfp.gz')
  if(process.argv.includes('--check'))assert(fs.readFileSync(file).equals(packed),id+' stale')
  else fs.writeFileSync(file,packed)
  console.log(id,size,packed.length,tracks,sprites)
}
function encode(id,base,compiler=compile){
  assert.equal(base.length,W*H*4)
  const paths=[],runs=[]
  const sprites=new Map(),commands=Array.from({length:N},()=>[])
  let tick=0
  const writes=new WeakMap()
  function place(sprite,x,y,alpha){
    assert((x|0)===x && (y|0)===y,'Expected signed 32-bit sprite coordinates')
    assert(Number.isInteger(alpha) && alpha>=0 && alpha<=255,'Invalid sprite opacity')
    commands[tick].push(sprite.id,x,y,alpha)
  }
  const surface={
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++){
        const start=((y+j)*W+x)*4
        data.set(base.subarray(start,start+w*4),j*w*4)
      }
      return new ImageData(data,w,h)
    },
    recordDrift([x,y,w],curves,spans,image){
      writes.set(image,y*W+x)
      assert.equal(w,W)
      for(let j=0;j<spans.length;j+=3)runs.push(y*W+x+spans[j],spans[j+1],paths.length+spans[j+2])
      for(const {path} of curves)paths.push(path)
    },
    putImageData(image,x,y){
      assert.equal(writes.get(image),y*W+x,'Unrecorded canvas write in '+id+' at tick '+tick)
    },
    blend(image,x,y,alpha){
      const {width:w,height:h,data}=image
      assert(Number.isInteger(w) && w>0 && w<=W && Number.isInteger(h) && h>0 && h<=H,
        'Invalid sprite dimensions')
      assert((data instanceof Uint8ClampedArray || data instanceof Uint8Array) &&
        data.byteLength===w*h*4,'Invalid sprite data')
      const cached=sprites.get(image)
      if(!cached)sprites.set(image,{id:sprites.size,width:w,height:h,rgba:Buffer.from(data)})
      else {
        // Compare the current view without allocating a second pixel copy.
        const view=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
        assert(cached.width===w && cached.height===h && cached.rgba.equals(view),
          'Reused mutated sprite at tick '+tick+'; use a distinct image per cel')
      }
      place(sprites.get(image),x,y,alpha)
    },
    fillRect(x,y,w,h){
      assert.equal(w,2);assert.equal(h,2)
      const pixel=Buffer.from(this.fillStyle.slice(1)+'ff','hex')
      if(!sprites.has(this.fillStyle))sprites.set(this.fillStyle,{id:sprites.size,width:w,height:h,rgba:Buffer.alloc(w*h*4,pixel)})
      place(sprites.get(this.fillStyle),x,y,255)
    }
  }
  assert.throws(()=>surface.putImageData({},0,0),/Unrecorded canvas write/)
  const engine={memory:true,writes}
  const draw=compiler(surface,id,engine)
  for(;tick<N;tick++){
    draw(tick)
    for(const track of engine.tracks){
      assert(Number.isInteger(track.value))
      track.steps[tick]=track.value
    }
  }
  // QFP2 filters blocks of the original QFP1 word stream before gzip.
  // The reader expands directly into the player's ordinary QFP1 buffer.
  assert.equal(require('node:os').endianness(),'LE')
  const chunks=[]
  let size=0,blocks=0
  const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
  function block(kind,count,...parts){
    assert(count>0)
    chunks.push(words(kind,count),...parts)
    size+=4*count
    blocks++
  }
  function raw(data){block(0,data.length/4,data)}
  // Split tuples into columns, keeping decoder scratch below 33 KiB.
  // In LIFT triples only the first column holds absolute addresses.
  function columns(data,width){
    for(let start=0;start<data.length;start+=2048*width){
      const rows=Math.min(2048,(data.length-start)/width)
      const planes=new Uint32Array(width*rows)
      for(let j=0;j<width;j++)for(let i=0;i<rows;i++){
        const at=start+i*width+j
        planes[j*rows+i]=data[at]-(width===3 && !j && i?data[at-width]:0)
      }
      block(width,planes.length,Buffer.from(planes.buffer))
    }
  }
  raw(words(0x31504651,W,H,N,engine.tracks.length,sprites.size))
  const palette=new Map(),index=Buffer.alloc(W*H)
  for(let i=0;i<index.length;i++){
    const color=base.readUInt32LE(4*i)
    if(!palette.has(color))palette.set(color,palette.size)
    index[i]=palette.get(color)
  }
  if(palette.size<=256){
    const table=new Uint32Array(256)
    table.set([...palette.keys()])
    block(1,index.length,Buffer.from(table.buffer),index)
  }else raw(base)
  for(const {offsets,keys,ramps,steps} of engine.tracks){
    raw(words(keys.length,ramps[0].length/4,ramps.length))
    const gaps=offsets.map((v,i)=>i?v-offsets[i-1]:v)
    block(5,gaps.length,Buffer.from(gaps.buffer))
    assert(keys.every(k=>k<=65535))
    block(2,keys.length,Buffer.from(Uint16Array.from(keys).buffer))
    raw(Buffer.concat([...ramps,Buffer.from(steps.buffer)]))
  }
  for(const s of sprites.values()){
    raw(words(s.width,s.height))
    raw(s.rgba)
  }
  for(const list of commands){
    raw(words(list.length/4))
    columns(list,4)
  }
  if(paths.length){
    raw(words(0x5446494c,paths.length,runs.length/3))
    raw(Buffer.concat(paths.map(p=>Buffer.from(p.buffer))))
    columns(runs,3)
  }
  assert(size<33554432 && blocks<=2048 && paths.length<=4096 && sprites.size<=128 && commands.every(c=>c.length<=8192))
  const packed=gzipSync(Buffer.concat([words(0x32504651,blocks),...chunks]),{level:9})
  return {packed,size,tracks:engine.tracks.length,sprites:sprites.size}
}
module.exports={encode,record,plate}
if(require.main===module)(async()=>{
  const selected=process.argv.find(s=>s.startsWith('--scene='))
  const targets=selected?scenes.filter(s=>s.id===selected.slice(8)):scenes
  assert(targets.length,'Unknown scene')
  for(const {id} of targets)await bake(id)
})()
