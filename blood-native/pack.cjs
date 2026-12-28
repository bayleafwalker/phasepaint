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
  engine.tracks=patches.map(p=>{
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
async function bake(id){
  const base=await sharp(path.join(root,id+'.png')).ensureAlpha().raw().toBuffer()
  assert.equal(base.length,W*H*4)
  const paths=[],runs=[]
  const sprites=new Map(),commands=Array.from({length:N},()=>[])
  let tick=0
  const surface={
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++){
        const start=((y+j)*W+x)*4
        data.set(base.subarray(start,start+w*4),j*w*4)
      }
      return new ImageData(data,w,h)
    },
    recordDrift([x,y,w],curves,spans){
      assert.equal(w,W)
      for(let j=0;j<spans.length;j+=3)runs.push(y*W+x+spans[j],spans[j+1],paths.length+spans[j+2])
      for(const {path} of curves)paths.push(path)
    },
    putImageData(){}, // restore and scatter are implicit in the native loop
    blend(image,x,y,alpha){
      if(!sprites.has(image))sprites.set(image,{id:sprites.size,width:image.width,height:image.height,rgba:Buffer.from(image.data)})
      commands[tick].push(sprites.get(image).id,x,y,alpha)
    },
    fillRect(x,y,w,h){
      assert.equal(w,2);assert.equal(h,2)
      const pixel=Buffer.from(this.fillStyle.slice(1)+'ff','hex')
      if(!sprites.has(this.fillStyle))sprites.set(this.fillStyle,{id:sprites.size,width:w,height:h,rgba:Buffer.alloc(w*h*4,pixel)})
      commands[tick].push(sprites.get(this.fillStyle).id,x,y,255)
    }
  }
  const engine={memory:true}
  const draw=compile(surface,id,engine)
  for(;tick<N;tick++){
    draw(tick)
    for(const track of engine.tracks){
      assert(Number.isInteger(track.value))
      track.steps[tick]=track.value
    }
  }
  const chunks=[]
  function words(...values){chunks.push(Buffer.from(Uint32Array.from(values).buffer))}
  assert.equal(require('node:os').endianness(),'LE')
  words(0x31504651,W,H,N,engine.tracks.length,sprites.size)
  chunks.push(base)
  for(const {offsets,keys,ramps,steps} of engine.tracks){
    words(keys.length,ramps[0].length/4,ramps.length)
    chunks.push(Buffer.from(offsets.buffer),Buffer.from(keys.buffer),...ramps,Buffer.from(steps.buffer))
  }
  for(const s of sprites.values()){
    words(s.width,s.height)
    chunks.push(s.rgba)
  }
  for(const list of commands)words(list.length/4,...list)
  if(paths.length){
    words(0x5446494c,paths.length,runs.length/3)
    for(const path of paths)chunks.push(Buffer.from(path.buffer))
    chunks.push(Buffer.from(Uint32Array.from(runs).buffer))
  }
  const bytes=Buffer.concat(chunks)
  assert(bytes.length<33554432 && paths.length<=4096 && sprites.size<=128 && commands.every(c=>c.length<=8192))
  const packed=gzipSync(bytes,{level:9})
  const file=path.join(__dirname,'packs',id+'.qfp.gz')
  if(process.argv.includes('--check'))assert(fs.readFileSync(file).equals(packed),id+' stale')
  else fs.writeFileSync(file,packed)
  console.log(id,bytes.length,packed.length,engine.tracks.length,sprites.size)
}
;(async()=>{for(const {id} of scenes)await bake(id)})()
