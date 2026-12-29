// Extract one portable camera frame without starting a browser.
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {readShot,shotAt} from './shots.mjs'

const [directory,shot,ms,destination]=process.argv.slice(2)
if(!process.env.PLAYER||!destination)
  throw Error('Set PLAYER and run node shot-frame.mjs CAMERA_DIRECTORY SHOT.json ELAPSED_MS OUTPUT.ppm')
const root=resolve(directory)
function read(path,limit){
  if(statSync(path).size>limit)throw Error('Oversized camera input')
  return readFileSync(path)
}
const spec=JSON.parse(read(join(root,'camera.json'),1024*1024))
const packed=read(join(root,'demo.qfp.gz'),34*1024**2)
if(createHash('sha256').update(packed).digest('hex')!==spec.pack)throw Error('Damaged pack')
const raw=gunzipSync(packed,{maxOutputLength:32*1024**2})
const {width:w,height:h,cameras,frames,hz}=spec
if(raw.toString('ascii',0,4)!=='LFB1'||w!==raw.readUInt32LE(4)||h!==raw.readUInt32LE(8)||
  w<1||w>1720||h<1||h>720||hz!==raw.readUInt32LE(12)||hz<1||hz>1000||
  !Array.isArray(cameras)||cameras.length<3||!Number.isInteger(frames)||frames<1||
  frames*cameras.length>4096||raw.readUInt32LE(16)!==2||
  raw.readUInt32LE(32)!==frames*cameras.length||raw.readUInt32LE(44)!==cameras.length)
  throw Error('Invalid camera profile')
const {line}=await readShot(read(shot,128*1024).toString('utf8'),spec)
const pose=shotAt(line,ms,spec)
const {slot,t,zoom:z,x,y}=pose,n=cameras.length
const phases=[t*n+slot,frames*n,slot,n]
const rgba=execFileSync(process.env.PLAYER,['--draw-phases','demo',...phases.map(String)],
  {env:{...process.env,PP_PACK_DIR:root},maxBuffer:6<<20,timeout:30000})
if(rgba.length!==4*w*h)throw Error('Incomplete Blood output')
const left=Math.max(0,Math.min(x-Math.floor(w/(2*z)),w-Math.ceil(w/z)))
const top=Math.max(0,Math.min(y-Math.floor(h/(2*z)),h-Math.ceil(h/z)))
const rgb=Buffer.alloc(3*w*h)
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const src=4*((top+Math.floor(j/z))*w+left+Math.floor(i/z))
  const dst=3*(j*w+i)
  rgb[dst]=rgba[src];rgb[dst+1]=rgba[src+1];rgb[dst+2]=rgba[src+2]
}
writeFileSync(destination,Buffer.concat([Buffer.from('P6\n'+w+' '+h+'\n255\n'),rgb]),{flag:'wx'})
console.log(JSON.stringify({...pose,offset:cameras[slot],sample:t*spec.stride,phases}))
