import {gunzipSync, gzipSync} from 'node:zlib'
import {readFile, writeFile, stat} from 'node:fs/promises'

// Deliberately narrow input. Only opaque, palette-only QFP tracks can become
// independent SVG fill animations without changing the order of composition.
const W=1720,H=720,N=W*H,LIMIT=32*1024*1024
const guard=(ok,message='Invalid or unsupported QFP')=>{if(!ok)throw Error(message)}
const gcd=(x,y)=>y?gcd(y,x%y):x
const rgb=c=>'#'+[0,8,16].map(s=>((c>>>s)&255).toString(16).padStart(2,'0')).join('')

function expand(gz){
  guard(gz.length<=LIMIT)
  const raw=gunzipSync(gz,{maxOutputLength:LIMIT})
  guard(raw.length>=24)
  if(raw.toString('ascii',0,4)==='QFP1'){
    guard(raw.length%4===0)
    return new Uint32Array(raw.buffer,raw.byteOffset,raw.length/4)
  }
  guard(raw.readUInt32LE(0)===0x32504651)
  const blocks=raw.readUInt32LE(4),out=new Uint32Array(LIMIT/4)
  guard(blocks>0&&blocks<=2048)
  let p=8,n=0
  for(let b=0;b<blocks;b++){
    guard(p+8<=raw.length)
    const type=raw.readUInt32LE(p),length=raw.readUInt32LE(p+4)
    p+=8
    guard(type===0||type===2||type===5,'Only raw, u16 and delta-offset QFP2 blocks are supported')
    const bytes=type===2?2:4
    guard(length>0&&length+n<=out.length&&p+length*bytes<=raw.length)
    for(let i=0;i<length;i++,p+=bytes){
      let x=raw.readUIntLE(p,bytes)
      if(type===5&&i){guard(x>0&&x+out[n-1]<=0xffffffff);x+=out[n-1]}
      out[n++]=x
    }
  }
  guard(p===raw.length)
  return out.subarray(0,n)
}

function parse(gz){
  const words=expand(gz)
  let pos=0
  const take=n=>{
    guard(n>0&&pos+n<=words.length)
    pos+=n
    return words.subarray(pos-n,pos)
  }
  const [magic,w,h,steps,count,sprites]=take(6)
  guard(magic===0x31504651&&w===W&&h===H&&steps===384&&count>0&&count<=64&&!sprites)
  const base=take(N),tracks=[]
  for(let i=0;i<count;i++){
    const [length,size,banks]=take(3)
    guard(length<=N&&size<=4096&&size%16===0&&banks>0&&banks<=24)
    const offsets=take(length),keys=take(length),colors=take(size*banks),poses=take(384)
    guard(offsets.every(n=>n<N)&&keys.every(n=>n<size)&&poses.every(n=>n<banks*16))
    tracks.push({offsets,keys,colors,poses,size,mod:384,step:1,offset:0,slots:384})
  }
  guard(!take(384).some(Boolean),'Sprite commands are unsupported')
  if(words[pos]===0x534b4c43){
    pos++
    for(const track of tracks){track.mod=take(1)[0];guard(track.mod>0)}
  }
  if(words[pos]===0x544e4954){
    pos++
    guard(take(count).every(n=>n<=1))
  }
  let hz=12
  if(words[pos]===0x3130464c){
    pos++
    hz=take(1)[0]
    guard(hz>0&&hz<=1000)
    for(const track of tracks){
      const [mod,step,offset,slots]=take(4)
      guard(step<mod&&offset<mod&&slots>0&&slots<=384)
      Object.assign(track,{mod,step,offset,slots})
    }
  }
  guard(pos===words.length,'Unexpected QFP trailer')
  return {base,tracks,hz}
}

function motion(t,key,hz){
  const {step,offset,mod,slots,size,colors,poses}=t
  const period=mod/gcd(mod,step)
  guard(period<=4096,'Sample period exceeds 4096')
  const ink=[],times=[]
  let last
  for(let i=0;i<period;i++){
    const slot=Math.floor(((i*step+offset)%mod)*slots/mod)
    const phase=poses[Math.floor(slot*384/slots)]
    const c=colors[(phase>>4)*size+(key&~15)+((key+phase)&15)]
    guard((c>>>24)===255,'Partial alpha is unsupported')
    if(c!==last){ink.push(rgb(c));times.push(i/period);last=c}
  }
  if(ink.length===1)return [ink[0],'']
  times.push(1)
  ink.push(ink[0])
  const animation='<animate attributeName="fill" calcMode="discrete" dur="'+period/hz+
    's" repeatCount="indefinite" keyTimes="'+times.join(';')+'" values="'+ink.join(';')+'"/>'
  return [ink[0],animation]
}

// Group equal histories into one path. Collapse adjacent pixels to runs.
// Any logical downsampling must preserve the identity of every subpixel.
export function compile(gz,{width=W,height=H,cell=1}={}){
  guard([width,height,cell].every(n=>Number.isSafeInteger(n)&&n>0)&&width<=W&&height<=H&&
    width%cell===0&&height%cell===0,'Invalid source crop or cell size')
  const {base,tracks,hz}=parse(gz)
  const paths=[],ids=new Map(),map=new Uint32Array(N)
  let animations=0,budget=0
  function group([fill,animation]){
    const signature=fill+animation
    if(!ids.has(signature)){
      guard(paths.length<2048,'Too many distinct colour histories')
      ids.set(signature,paths.length)
      paths.push({fill,animation,runs:[]})
      if(animation)animations++
    }
    return ids.get(signature)
  }
  for(const t of tracks){
    const keys=new Map()
    for(let i=0;i<t.keys.length;i++){
      const n=t.offsets[i],key=t.keys[i]
      guard(!map[n],'Overlapping tracks are unsupported')
      if(!keys.has(key)){
        budget+=t.mod/gcd(t.mod,t.step)
        guard(budget<=2000000,'Curve budget exceeded')
        keys.set(key,group(motion(t,key,hz)))
      }
      map[n]=keys.get(key)+1
    }
  }
  const still=new Map()
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=y*W+x
    if(map[p])continue
    guard((base[p]>>>24)===255)
    if(!still.has(base[p]))still.set(base[p],group([rgb(base[p]),''])+1)
    map[p]=still.get(base[p])
  }
  for(let y=0;y<height;y+=cell){
    for(let x=0;x<width;){
      const start=x,id=map[y*W+x]
      do{
        for(let dy=0;dy<cell;dy++)for(let dx=0;dx<cell;dx++)
          guard(map[(y+dy)*W+x+dx]===id,'Unequal subpixels in a logical cell')
        x+=cell
      }while(x<width&&map[y*W+x]===id)
      const length=(x-start)/cell
      paths[id-1].runs.push('M'+start/cell+' '+y/cell+'h'+length+'v1h-'+length+'z')
    }
  }
  const lines=paths.filter(t=>t.runs.length).map(({runs,fill,animation})=>
    '<path fill="'+fill+'" d="'+runs.join('')+'"'+(animation?'>'+animation+'</path>':'/>'))
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
    '" viewBox="0 0 '+width/cell+' '+height/cell+'" shape-rendering="crispEdges">\n'+lines.join('\n')+'\n</svg>\n'
  return {svg,paths:lines.length,animations,hz}
}

if(import.meta.main){
  const [file,out,...dims]=process.argv.slice(2)
  guard(file&&out&&[0,3].includes(dims.length),'node export.mjs INPUT.qfp.gz OUTPUT.svg [WIDTH HEIGHT CELL]')
  guard((await stat(file)).size<=LIMIT)
  const [width,height,cell]=dims.map(Number)
  const {svg,...stats}=compile(await readFile(file),{width,height,cell})
  await writeFile(out,svg,{flag:'wx'})
  console.log({...stats,bytes:svg.length,gzip:gzipSync(svg,{level:9}).length})
}
