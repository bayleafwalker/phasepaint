// Neighbouring samples must never pull apart by more than one extra pixel.
// Check each distinct pair once across the whole loop, including still paint.
const fs=require('node:fs'),sharp=require('sharp'),assert=require('node:assert/strict')
const code=['wasm','scenes','palette','scene'].map(id=>fs.readFileSync(id+'.js','utf8')).join('\n')
class ImageData{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const {compile,scenes}=new Function('ImageData',code+'\nreturn {compile,scenes}')(ImageData)
function audit([x,y,w,h],curves,spans) {
  const ids=new Uint16Array(w*h), pairs=new Set()
  for(let i=0;i<spans.length;i+=3)ids.fill(spans[i+2]+1,spans[i],spans[i]+spans[i+1])
  const paths=[new Int32Array(384),...curves.map(c=>c.path)]
  let failures=0, worst=1, where=[]
  function check(i,j){
    const a=ids[i],b=ids[j]
    if(a===b)return
    const key=Math.min(a,b)*65536+Math.max(a,b)
    if(pairs.has(key))return
    pairs.add(key)
    let peak=0
    for(let t=0;t<384;t++){
      const delta=paths[a][t]-paths[b][t], dy=Math.round(delta/w)
      peak=Math.max(peak,Math.abs(dy),Math.abs(delta-dy*w))
    }
    if(peak>1){
      failures++
      if(peak>worst){where=[];worst=peak}
      if(peak===worst && where.length<5)where.push([i%w+x,Math.floor(i/w)+y,a,b])
    }
  }
  for(let i=0;i<ids.length;i++){
    if(i%w)check(i,i-1)
    if(i>=w)check(i,i-w)
  }
  if(failures)throw Error(JSON.stringify({failures,worst,where}))
  return pairs.size
}
assert.throws(()=>audit([0,0,20,1],[{path:new Int32Array(384).fill(2)}],[4,2,0]),/failures/)
;(async()=>{
 for(const {id} of scenes){
  if(process.argv[2] && process.argv[2]!==id)continue
  const base=await sharp(id+'.png').ensureAlpha().raw().toBuffer()
  const ctx={
    getImageData(x,y,w,h){
      const data=new Uint8ClampedArray(w*h*4)
      for(let j=0;j<h;j++){const pos=((j+y)*1720+x)*4;data.set(base.subarray(pos,pos+w*4),j*w*4)}
      return new ImageData(data,w,h)
    },
    recordDrift(rect,curves,spans){
      try{console.log(id,rect,audit(rect,curves,spans),'neighbour trajectory pairs')}
      catch(e){console.error(id,rect,e.message);process.exitCode=1}
    }
  }
  compile(ctx,id,{})
 }
})()
