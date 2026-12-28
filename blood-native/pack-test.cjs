const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {encode,record,plate}=require('./pack.cjs')
const code=['wasm','palette'].map(id=>fs.readFileSync(path.join(__dirname,'..',id+'.js'),'utf8')).join('\n')
const base=Buffer.alloc(1720*720*4)
function fixture(count,draw=()=>{}){
  const score=(ctx,id,patch)=>{
    const patches=Array.from({length:count},(_,x)=>patch([x,0,1,1],16,()=>[0,1]))
    return t=>{
      for(const paint of patches)paint(t)
      draw(ctx,t)
    }
  }
  const compile=new Function('score','record',code+'\nbind=record;return compile')(score,record)
  return encode('fixture',base,compile)
}
function image(width=1,height=1){
  return {width,height,data:new Uint8ClampedArray(4)}
}
assert.equal(fixture(64).tracks,64)
assert.throws(()=>fixture(65),/patch count/)
for(const [w,h] of [[0,1],[1,0],[1721,1],[1,721],[1.5,1],[2,1]]){
  const invalid=image(w,h)
  assert.throws(()=>fixture(1,ctx=>ctx.blend(invalid,0,0,255)),/sprite dimensions|sprite data/)
}
const s=image()
for(const opacity of [-1,256,1.2,NaN,undefined]){
  assert.throws(()=>fixture(1,ctx=>ctx.blend(s,0,0,opacity)),/opacity/)
}
for(const x of [2147483648,-2147483649,NaN,.25]){
  assert.throws(()=>fixture(1,ctx=>ctx.blend(s,x,0,255)),/coordinates/)
}
assert.throws(()=>fixture(1,(ctx,t)=>{
  s.data[0]=t
  ctx.blend(s,0,0,255)
}),/mutated sprite/)
assert.equal(fixture(1,(ctx,t)=>{
  ctx.blend(s,-1,-1,255)
  ctx.blend(s,0,0,t%256)
}).sprites,1)
console.log('Pack authoring checks passed')

// Optionally run the real QFP2 encoder and installed player end to end.
// Use a nonzero data offset and change the order on alternate ticks.
if(process.argv[2]){
  const os=require('node:os')
  const {execFileSync}=require('node:child_process')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pp-pack-'))
  try{
    base.fill(Buffer.from([27,53,91,255]))
    const layers=[[183,73,4,125,179],[7,106,237,211,142]].map(values=>{
      const data=new Uint8ClampedArray(12).subarray(4)
      data.set(values.slice(0,4),4)
      return [{width:2,height:1,data},values[4]]
    })
    const order=t=>t%2?[1,0]:[0,1]
    const {packed}=fixture(0,(ctx,t)=>{
      for(const i of order(t))ctx.blend(layers[i][0],-1,0,layers[i][1])
    })
    fs.writeFileSync(path.join(dir,'demo.qfp.gz'),packed)
    for(const tick of [0,1]){
      const got=execFileSync(process.argv[2],['--dump','demo',String(tick)],{
        env:{...process.env,PP_PACK_DIR:dir},maxBuffer:base.length+1024,timeout:10000
      })
      const expected=Buffer.from(base)
      for(const i of order(tick)){
        const [{data},opacity]=layers[i]
        const a=Math.round(data[7]*opacity/255)
        for(let c=0;c<3;c++)expected[c]=Math.round((a*data[c+4]+(255-a)*expected[c])/255)
      }
      assert(got.equals(expected),'encoded overlap mismatch at tick '+tick)
    }
    console.log('Native QFP2 sprite overlap passed')
  }finally{
    fs.rmSync(dir,{recursive:true})
  }
}

// A transposed source has exactly the right byte count.
;(async()=>{
  const sharp=require('sharp')
  const png=(width,height,alpha)=>sharp({create:{width,height,channels:4,
    background:{r:1,g:2,b:3,alpha}}}).png().toBuffer()
  await assert.rejects(plate(await png(720,1720,1)),/plate dimensions/)
  await assert.rejects(plate(await png(1720,720,.99)),/opaque plate/)
  await plate(await png(1720,720,1))
  console.log('Plate dimensions and opacity passed')
})()
