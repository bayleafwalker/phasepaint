import {execFileSync} from 'node:child_process'
import {writeFileSync,readFileSync,mkdtempSync,rmSync,statSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {stream} from '../../living/native-stream.mjs'
import {fixture,frameSize,observations,changed,summarize,validateCapture} from './matrix.mjs'
import {wallSample} from './hosts.mjs'

const lut=Buffer.from(Array.from({length:256},(_,c)=>Math.round(255*Math.pow(c/255,2.2))))
function nativeMap(width,height){
  // Independent destination-index oracle, including black letterbox rows.
  const large=Math.max(width,height)
  const w=Math.max(1,Math.trunc(width*32/large)),h=Math.max(1,Math.trunc(height*32/large))
  const offset=(u,n,size)=>Math.floor((2*(u-((32-n)>>1))+1)*size/(2*n))
  const indices=[]
  for(let i=0;i<1024;i++){
    const x=offset(i%32,w,width),y=offset(i>>5,h,height)
    if(x>=0&&x<width&&y>=0&&y<height)indices.push([3*i,4*(x+y*width)])
  }
  const output=Buffer.alloc(frameSize)
  return frame=>{
    for(const [to,from] of indices){
      output[to]=lut[frame[from]]
      output[to+1]=lut[frame[from+1]]
      output[to+2]=lut[frame[from+2]]
    }
    return output
  }
}

function cold(id,mode){
  return execFileSync(process.execPath,[fileURLToPath(new URL('./matrix-node.mjs',import.meta.url)),id,String(mode)],
    {stdio:['ignore','pipe','inherit'],maxBuffer:64*1024**2,timeout:120000})
}

export async function inspect(id){
  const {packed,decoded,width,height,hz,loop,hash}=fixture(id)
  const folder=mkdtempSync(join(tmpdir(),'phasepaint-led-'))
  try{
    writeFileSync(join(folder,'demo.qfp.gz'),packed)
    const map=nativeMap(width,height)
    // The Wasm process terminates before native playback starts. Repeated
    // equal RGB frames are run-length encoded solely for the test transport.
    const wire=cold(id,'loop')
    if(!wire.length||wire.length%(frameSize+4))throw Error('Incomplete node log')
    const frames=[]
    let cursor=0,last=null
    await stream(folder,loop+1,width*height*4,(rgba,t)=>{
      if(cursor<wire.length&&wire.readUInt32LE(cursor)===t){
        last=wire.subarray(cursor+4,cursor+4+frameSize)
        cursor+=4+frameSize
      }
      if(!last||!map(rgba).equals(last))throw Error('Full loop differs at sample '+t)
      frames.push(last)
    })
    if(cursor!==wire.length||!frames[loop].equals(frames[0]))throw Error('Invalid wrap')
    // At most 5 ms initial skew and <36 ms relative drift between resets.
    const limit=Math.ceil((5+900000*40/1e6)*hz/1000)
    const bounds=[]
    for(let d=0;d<=limit;d++){
      let maximum=0,at=0,different=0
      for(let t=0;t<loop;t++){
        const count=changed(frames[t],frames[(t+d)%loop])
        if(count>0)different++
        if(count>maximum){maximum=count;at=t}
      }
      bounds.push({gap:d,maximum,at,different})
    }
    const pairs=[]
    for(let boot=0;boot<4;boot++){
      const rows=Array.from(observations(boot)),wire=cold(id,boot)
      if(wire.length!==rows.length*frameSize)throw Error('Incomplete reboot log')
      const clocks=decoded.readUInt32LE(16)
      const input=Buffer.alloc(rows.length*clocks*8)
      let pos=0
      for(const {a} of rows){
        const t=wallSample(a,hz)
        for(let i=0;i<clocks;i++){
          const [m,step,start]=[0,4,8].map(j=>BigInt(decoded.readUInt32LE(32+12*i+j)))
          pos=input.writeUInt32LE(Number((t*step+start)%m),pos)
          pos=input.writeUInt32LE(Number(m),pos)
        }
      }
      await stream(folder,rows.length,width*height*4,(rgba,i)=>{
        const {a,b}=rows[i],left=Buffer.from(map(rgba)),right=wire.subarray(i*frameSize,(i+1)*frameSize)
        const expected=ms=>frames[Number(wallSample(ms,hz)%BigInt(loop))]
        if(!left.equals(expected(a))||!right.equals(expected(b)))throw Error('Cold seek mismatch')
        pairs.push({a,b,left,right})
      },'--phase-stream',input)
    }
    const drift=summarize(pairs,hz)
    if(drift.sampleGap>limit||drift.maxPixels>Math.max(...bounds.map(s=>s.maximum)))
      throw Error('Clock model exceeded computed bound')
    return {id,packSha256:hash,hz,loop,bounds,drift}
  }finally{rmSync(folder,{recursive:true,force:true})}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,path]=process.argv.slice(2)
  if(mode==='capture'){
    if(!path||statSync(path).size>10*1024**2)throw Error('Expected capture JSON up to 10 MiB')
    console.log(JSON.stringify(await validateCapture(JSON.parse(readFileSync(path))),null,2))
  }else{
    if(!process.env.PLAYER)throw Error('Set PLAYER to native Blood with --phase-stream')
    const results=[]
    for(const id of mode?[mode]:['north-mole','last-ferry','reed-light','glasswater'])results.push(await inspect(id))
    console.log(JSON.stringify(results,null,2))
  }
}
