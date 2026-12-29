// Offline measurement kit. No display control, instrument I/O or network.
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {crc32,inflateSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {png} from './output.mjs'
import {project,resolve as palette} from './light.mjs'
import {reference} from './reference.mjs'

const modes={srgb:[1,13,0,1],p3:[12,13,0,1],hdr:[9,16,0,1]}
const grey=x=>[x,x,x]
const patches={
  black:grey(0),shadow:grey(.001),toe:grey(.0031308),dark:grey(.02),grey:grey(.18),
  mid:grey(.5),white:grey(1),red:[1,0,0],green:[0,1,0],blue:[0,0,1],
  ember:[1,.07,0],lagoon:[.026,.55,.72],leaf:[.16,.52,.056],dusk:[.41,.138,.26]
}
const peaks={peak400:grey(400/203),peak1000:grey(1000/203)}
const side=1000, margin=340
const sha=b=>createHash('sha256').update(b).digest('hex')
const check=(ok,message)=>{if(!ok)throw Error(message)}
const signature=Buffer.from('89504e470d0a1a0a','hex')

function targets(white){
  check(Number.isFinite(white)&&white>0&&white<=10000,'Specify SDR white in cd/m²')
  const rows=[]
  for(const mode of Object.keys(modes))
    for(const [name,linear] of Object.entries(mode==='hdr'?{...patches,...peaks}:patches))
      rows.push({file:mode+'-'+name+'.png',mode,linear,...reference(mode,linear,white)})
  return rows
}

// Accept only the exact RGB layout produced by Light desk. Check chunk
// integrity, transfer metadata, the entire meter window and the entire surround.
export function checkRaster(bytes,{mode,codes}){
  const depth=mode==='srgb'?8:16
  const sequence=depth===8?['IHDR','cICP','sRGB','IDAT','IEND']:['IHDR','cICP','IDAT','IEND']
  check(bytes.subarray(0,8).equals(signature),'PNG signature')
  let pos=8,raw
  const stride=1+side*3*(depth/8)
  for(const tag of sequence){
    const n=bytes.readUInt32BE(pos), start=pos+8, end=start+n
    check(end+4<=bytes.length&&bytes.toString('latin1',pos+4,start)===tag,'PNG layout '+tag)
    check(crc32(bytes.subarray(pos+4,end))===bytes.readUInt32BE(end),'CRC '+tag)
    const data=bytes.subarray(start,end)
    if(tag==='IHDR')check(n===13&&data.readUInt32BE()===side&&data.readUInt32BE(4)===side&&
      data.subarray(8).equals(Buffer.from([depth,2,0,0,0])),'Raster profile')
    if(tag==='cICP')check(data.equals(Buffer.from(modes[mode])),'Wrong primaries or transfer')
    if(tag==='sRGB')check(n===1&&data[0]===0,'sRGB intent')
    if(tag==='IEND')check(!n,'PNG trailer')
    if(tag==='IDAT')raw=inflateSync(data,{maxOutputLength:stride*side})
    pos=end+4
  }
  check(pos===bytes.length&&raw.length===stride*side,'PNG length')
  const pixel=Buffer.alloc(depth===8?3:6)
  codes.forEach((value,i)=>depth===8?pixel[i]=value:pixel.writeUInt16BE(value,i*2))
  const black=Buffer.alloc(stride),lit=Buffer.alloc(stride)
  lit.fill(pixel,1+margin*pixel.length,stride-margin*pixel.length)
  for(let y=0;y<side;y++){
    const expected=y<margin||y>=side-margin?black:lit
    check(raw.subarray(y*stride,(y+1)*stride).equals(expected),'Code or placement mismatch at row '+y)
  }
}

export async function build(folder,white){
  const rows=targets(white)
  await mkdir(folder)
  const owners=new Uint8Array(side*side)
  for(let y=margin;y<side-margin;y++)owners.fill(1,y*side+margin,(y+1)*side-margin)
  const pack={width:side,height:side,clocks:[],original:[grey(0),grey(0)],digest:'patch'}
  const p=project(pack)
  for(const row of rows){
    p.inks[1].base=row.linear
    const bytes=Buffer.from(await (await png(pack,owners,palette(pack,p),row.mode)).arrayBuffer())
    checkRaster(bytes,row)
    row.sha256=sha(bytes)
    await writeFile(join(folder,row.file),bytes,{flag:'wx'})
  }
  await writeFile(join(folder,'targets.json'),JSON.stringify({white,rows},null,2)+'\n',{flag:'wx'})
  await writeFile(join(folder,'readings.csv'),'file,X,Y,Z\n'+rows.map(r=>r.file+',,,\n').join(''),{flag:'wx'})
  return rows
}

async function small(path,max){
  const info=await stat(path)
  check(info.isFile()&&info.size<=max,'Oversized file '+path)
  return readFile(path)
}
export async function verify(folder){
  const manifest=JSON.parse(await small(join(folder,'targets.json'),65536))
  const rows=targets(manifest.white)
  check(Array.isArray(manifest.rows)&&manifest.rows.length===rows.length,'Wrong target count')
  for(const [i,row] of rows.entries()){
    const data=await small(join(folder,row.file),1024**2)
    checkRaster(data,row)
    row.sha256=sha(data)
    const saved=manifest.rows[i]
    check(saved?.file===row.file && saved.mode===row.mode && saved.sha256===row.sha256 &&
      JSON.stringify(saved.codes)===JSON.stringify(row.codes) &&
      JSON.stringify(saved.linear)===JSON.stringify(row.linear) &&
      Array.isArray(saved.XYZ) && saved.XYZ.length===3 &&
      saved.XYZ.every((v,k)=>Number.isFinite(v)&&Math.abs(v-row.XYZ[k])<1e-8),'Stale reference '+row.file)
  }
  return rows
}

const xy=([x,y,z])=>x+y+z>0?[x/(x+y+z),y/(x+y+z)]:null
export function analyse(rows,csv){
  const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  check(lines.shift()==='file,X,Y,Z','Expected file,X,Y,Z')
  const seen=new Set(),results=[]
  for(const line of lines){
    const [file,...cells]=line.split(',').map(s=>s.trim())
    const target=rows.find(row=>row.file===file)
    check(target&&!seen.has(file)&&cells.length===3,'Unknown, duplicate or incomplete row '+file)
    seen.add(file)
    if(cells.every(x=>!x))continue
    check(cells.every(s=>/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)&&
      Number.isFinite(+s)&&+s<=100000),'Invalid absolute XYZ for '+file)
    const measured=cells.map(Number)
    const observed=xy(measured),expected=xy(target.XYZ)
    results.push({file,measured,expected:target.XYZ,deltaY:measured[1]-target.XYZ[1],
      deltaXY:observed&&expected?observed.map((v,i)=>v-expected[i]):null})
  }
  check(results.length,'No readings supplied')
  return {measured:results.length,missing:rows.filter(r=>!results.some(v=>v.file===r.file)).map(r=>r.file),results}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [op,folder,arg]=process.argv.slice(2)
  if(op==='build')console.log((await build(folder,Number(arg))).length+' reference patches generated and checked')
  else if(op==='verify')console.log((await verify(folder)).length+' reference patches verified')
  else if(op==='compare'){
    const rows=await verify(folder)
    const csv=await small(arg,65536)
    console.log(JSON.stringify(analyse(rows,csv.toString()),null,2))
  }else throw Error('Use build DIR SDR_WHITE, verify DIR, or compare DIR readings.csv')
}
