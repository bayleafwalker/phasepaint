// Compare the same native grids, including the awkward short loops. Supply
// a verified build directory. No browser chrome, scaling, text or audio.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {gunzipSync} from 'node:zlib'
import sharp from 'sharp'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {edition} from './device/trial.mjs'
import {playback} from './time.mjs'

const fps=24
const cases=[
  ['Sailing','ferry',120,[]],
  ['Moored','ferry',15,[[288,false]]],
  ['57 waiting','station',4,[[100,false]]],
  ['49 waiting','station',4,[[101,false]]],
  ['Both histories','sorter',8,[]],
]

export function compare(input,decoded,exact){
  assert.equal(input.length,decoded.length,'Wrong decoded length')
  if(exact)assert.ok(input.equals(decoded),'Lossless RGB mismatch')
  let errors=0,maxDelta=0
  for(let i=0;i<input.length;i++){
    const diff=Math.abs(input[i]-decoded[i])
    errors+=diff*diff
    if(diff>maxDelta)maxDelta=diff
  }
  return {maxDelta,rgbPSNR:errors?+((10*Math.log10(255**2*input.length/errors)).toFixed(2)):null}
}

function frames(work,player,seconds,vector,loop){
  const hz=work.hz,step=hz/fps,total=seconds*hz
  assert.equal(hz,144)
  const session=playback(work,player)
  session.apply(0,{vector:work.tracks.map(()=>[0,true])})
  session.apply(0,{vector})
  const rgb=Buffer.alloc(work.width*work.height*3*seconds*fps)
  let missedTicks=0,updates=0
  const changes=[],starts=[]
  const size=work.width*work.height*3
  let first,previous,displayed
  // The host normally sleeps over repeated poses. Here inspect every tick
  // from inside its interval, including those between 24 Hz video frames.
  const tick=n=>Buffer.from(session.frame((n+0.25)*1000/hz).pixels)
  for(let i=0;i<total;i++){
    const rgba=tick(i)
    first??=rgba
    if(!previous||!previous.equals(rgba)){
      if(previous)updates++
      const current=Buffer.alloc(size)
      for(let j=0,k=0;j<rgba.length;j+=4){
        current[k++]=rgba[j]
        current[k++]=rgba[j+1]
        current[k++]=rgba[j+2]
        assert.equal(rgba[j+3],255)
      }
      starts.push(i)
      changes.push(current)
    }
    previous=rgba
    if(i%step===0){
      displayed=rgba
      changes.at(-1).copy(rgb,i/step*size)
    }else if(!rgba.equals(displayed))missedTicks++
  }
  if(loop){
    assert.ok(tick(total).equals(first),'The chosen clip does not close')
    if(!first.equals(previous))updates++
  }
  assert.ok(updates>0,'No motion')
  starts.push(total)
  return {rgb,changes:Buffer.concat(changes),starts,counts:{updates,missedTicks,total,frames:fps*seconds}}
}

function encode(dir,work,rgb,exact){
  const {width,height}=work
  const path=join(dir,exact?'rgb.mp4':'ordinary.mp4')
  const codec=exact?'libx264rgb':'libx264'
  const format=exact?'rgb24':'yuv420p'
  const run=(args,options={})=>execFileSync('ffmpeg',['-v','error','-nostdin',...args],options)
  run(['-y','-f','rawvideo','-pixel_format','rgb24','-video_size',width+'x'+height,
    '-framerate',String(fps),'-i','pipe:0','-an','-c:v',codec,'-preset','medium',
    '-crf',exact?'0':'18','-threads','1','-pix_fmt',format,path],{input:rgb})
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path]))
  assert.equal(probe.streams.length,1)
  const stream=probe.streams[0]
  assert.deepEqual([stream.codec_name,stream.width,stream.height,stream.pix_fmt,stream.avg_frame_rate,+stream.nb_frames],
    ['h264',width,height,exact?'gbrp':'yuv420p',fps+'/1',rgb.length/width/height/3])
  const decoded=run(['-threads','1','-i',path,'-f','rawvideo','-pix_fmt','rgb24','pipe:1'],
    {maxBuffer:rgb.length+1024*1024})
  return {bytes:statSync(path).size,...compare(rgb,decoded,exact)}
}

// Animated WebP coalesces identical frames and has a millisecond timebase.
// Check every source interval in the interior, and separately bound the
// departure of each encoded edge from the nearest nominal frame boundary.
export function verifyAnimation(rgb,decoded,bytesPerFrame,delays){
  assert.ok(delays.length>0&&delays.every(ms=>Number.isSafeInteger(ms)&&ms>0),'Invalid animation timing')
  assert.equal(decoded.length,delays.length*bytesPerFrame,'Wrong decoded animation length')
  const count=rgb.length/bytesPerFrame
  assert.ok(Number.isInteger(count))
  const edges=[]
  let time=0,offset=0
  for(const ms of delays){
    time+=ms
    edges.push(time)
    offset=Math.max(offset,Math.abs(time-1000*Math.round(time*fps/1000)/fps))
  }
  assert.ok(Math.abs(time-count*1000/fps)<=1,'Wrong animation duration')
  assert.ok(offset<=1,'Animation drift')
  let page=0
  for(let i=0;i<count;i++){
    const midpoint=(i+.5)*1000/fps
    while(midpoint>=edges[page])page++
    assert.ok(page<edges.length)
    assert.ok(rgb.subarray(i*bytesPerFrame,(i+1)*bytesPerFrame)
      .equals(decoded.subarray(page*bytesPerFrame,(page+1)*bytesPerFrame)),'Changed WebP frame '+i)
  }
  return {pages:delays.length,ms:time,edgeMs:+offset.toFixed(3)}
}

export function holds(starts,hz){
  assert.equal(starts[0],0)
  const ms=starts.map(t=>Math.round(t*1000/hz))
  const delays=ms.slice(1).map((end,i)=>end-ms[i])
  assert.ok(delays.every(d=>Number.isSafeInteger(d)&&d>0&&d<=65535),'Invalid hold')
  return delays
}

// The WebP writer used here replaces holds of 10 ms or less by 100 ms.
// Measure that output first, then set the 24-bit duration of each ANMF
// explicitly. Encoded image chunks stay untouched. Reject other changes.
export function writeTiming(bytes,delay){
  assert.equal(bytes.toString('ascii',0,4),'RIFF')
  assert.equal(bytes.readUInt32LE(4)+8,bytes.length)
  assert.equal(bytes.toString('ascii',8,12),'WEBP')
  let page=0,writerMs=0,restored=0
  for(let at=12;at<bytes.length;){
    const n=bytes.readUInt32LE(at+4)
    const next=at+8+n+(n&1)
    assert.ok(next<=bytes.length,'Truncated WebP')
    if(bytes.toString('ascii',at,at+4)==='ANMF'){
      assert.ok(n>=16&&page<delay.length,'Unexpected WebP frame')
      const actual=bytes.readUIntLE(at+20,3),target=delay[page++]
      writerMs+=actual
      if(actual!==target){
        assert.ok(target<=10&&actual===100,'Unexpected WebP timing')
        bytes.writeUIntLE(target,at+20,3)
        restored++
      }
    }
    at=next
  }
  assert.equal(page,delay.length,'WebP frame count')
  return {writerMs,restored}
}

// Give the alternative a second pass with every distinct change at its
// original time. Round the boundaries once so short holds cannot add up
// to an extra frame over a long clip.
async function animate(work,rgb,starts){
  const {width,height}=work
  const n=rgb.length/(width*height*3)
  const delay=starts?holds(starts,work.hz):holds(Array.from({length:n+1},(_,i)=>i),fps)
  assert.equal(delay.length,n)
  const raw={width,height:height*n,pageHeight:height,channels:3}
  const bytes=await sharp(rgb,{raw}).webp({lossless:true,minSize:true,effort:6,quality:90,loop:0,delay}).toBuffer()
  const timing=starts?writeTiming(bytes,delay):null
  const image=sharp(bytes,{animated:true})
  const info=await image.metadata()
  assert.deepEqual([info.width,info.pageHeight,info.pages],[width,height,info.delay.length])
  const decoded=await image.removeAlpha().raw().toBuffer()
  if(!starts)return {bytes:bytes.length,...verifyAnimation(rgb,decoded,width*height*3,info.delay)}
  assert.deepEqual(info.delay,delay,'WebP changed the holds')
  compare(rgb,decoded,true)
  const edges=starts.map(t=>t*1000/work.hz)
  const drift=Math.max(...edges.map(ms=>Math.abs(ms-Math.round(ms))))
  return {bytes:bytes.length,pages:n,ms:delay.reduce((a,b)=>a+b),edgeMs:+drift.toFixed(3),
    shortestMs:Math.min(...delay),...timing}
}

export async function compareClips(index,wasm,clips){
  const report={index,wasm:wasm.length,fps,webp:sharp.versions.webp,sharp:sharp.versions.sharp,
    ffmpeg:execFileSync('ffmpeg',['-version'],{encoding:'utf8'}).split('\n')[0].split(' ')[2],cases:[]}
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-movies-'))
  try{
    for(const {name,work,pack,seconds,vector,loop} of clips){
      const player=await openProgram(wasm,gunzipSync(pack))
      const {rgb,changes,starts,counts}=frames(work,player,seconds,vector,loop)
      const ordinary=encode(dir,work,rgb,false),exact=encode(dir,work,rgb,true)
      const webp=await animate(work,rgb)
      const variable=await animate(work,changes,starts)
      report.cases.push({name,seconds,program:pack.length,...counts,ordinary,exact,webp,variable})
    }
  }finally{rmSync(dir,{recursive:true})}
  return report
}

export async function study(folder){
  const {hashes,data}=edition(folder)
  const book=JSON.parse(readFileSync(join(folder,'edition.json')))
  const wasm=data.get('/'+book.engine.path)
  return compareClips(hashes.index,wasm,cases.map(([name,id,seconds,vector])=>{
    const work=book.works.find(w=>w.id===id)
    return {name,work,pack:data.get('/'+work.program.path),seconds,vector,loop:id!=='sorter'}
  }))
}

if(import.meta.main)console.log(JSON.stringify(await study(process.argv[2]),null,2))
