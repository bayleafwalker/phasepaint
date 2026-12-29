// Derive a measurement session from an actual Blood owner and its resolved ink.
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {openPainting,resolve as palette} from './light.mjs'
import {png} from './output.mjs'
import {reference,referenceRGB} from './reference.mjs'
import {checkRaster,analyse} from './meter.mjs'

const check=(ok,message)=>{if(!ok)throw Error(message)}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
async function read(path,max){
  const info=await stat(path)
  check(info.isFile()&&info.size<=max,'Invalid file size')
  return readFile(path)
}
export async function targets(source,witness,white){
  check(Number.isFinite(white)&&white>0&&white<=10000,'Invalid white')
  const wasm=await readFile(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
  const {pack}=await openPainting(wasm,new Blob([await read(source,48<<20)]))
  const raw=await read(witness,8<<20)
  const {version,x,y,ink,project}=JSON.parse(raw)
  check(version===1&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&
    x<pack.width&&y<pack.height,'Invalid sample position')
  const colour=palette(pack,project)[ink]
  check(pack.owners(BigInt(project.sample))[y*pack.width+x]===ink,'Wrong ink at sample')
  const rows=['srgb','p3','hdr'].map(mode=>({
    file:mode+'-ink.png',mode,...(mode==='hdr'?reference(mode,colour.linear,white):
      referenceRGB(mode,mode==='p3'?colour.wide:colour.sdr,white))
  }))
  return {colour,report:{white,painting:pack.digest,witness:hash(raw),x,y,ink,sample:project.sample,
    minute:project.minute,weather:project.weather,rows}}
}
export async function session(source,witness,folder,white,create){
  const {colour,report}=await targets(source,witness,white)
  const owners=new Uint8Array(1000000)
  for(let y=340;y<660;y++)owners.fill(1,y*1000+340,y*1000+660)
  const black={bytes:[0,0,0],wide:[0,0,0],linear:[0,0,0]}
  if(create)await mkdir(folder)
  for(const row of report.rows){
    const path=join(folder,row.file)
    const bytes=create?Buffer.from(await (await png({width:1000,height:1000},owners,
      [black,colour],row.mode)).arrayBuffer()):await read(path,1<<20)
    checkRaster(bytes,row)
    row.sha256=hash(bytes)
    if(create)await writeFile(path,bytes,{flag:'wx'})
  }
  const manifest=join(folder,'sample.json')
  const text=JSON.stringify(report,null,2)+'\n'
  if(create){
    await writeFile(manifest,text,{flag:'wx'})
    await writeFile(join(folder,'readings.csv'),'file,X,Y,Z\n'+report.rows.map(r=>r.file+',,,\n').join(''),{flag:'wx'})
  }else check(String(await read(manifest,65536))===text,'Stale sample report')
  return report
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [op,source,witness,folder,white,csv]=process.argv.slice(2)
  check(['build','verify','compare'].includes(op),'Use build|verify|compare PACK SAMPLE.json DIRECTORY SDR_WHITE [CSV]')
  const report=await session(source,witness,folder,Number(white),op==='build')
  if(op==='compare')report.readings=analyse(report.rows,String(await read(csv,65536)))
  console.log(JSON.stringify(report,null,2))
}
