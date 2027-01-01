// Build an ordinary static directory. The authoring modules and the compiler
// stay here. Only the original Wasm, media and UI are needed for playback.
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {basename,join,relative,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync,gzipSync} from 'node:zlib'
import {build,transform} from 'esbuild'
import sharp from 'sharp'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import * as talk from './talk.mjs'
import {page} from './shell.mjs'
import {playback} from './time.mjs'
import {recordings} from './post/bind.mjs'

const source=fileURLToPath(new URL('.',import.meta.url))
const read=path=>readFile(new URL(path,import.meta.url))
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const safe=/^[a-z][a-z0-9-]{0,40}$/
const integer=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
function check(value,msg){if(!value)throw Error('Invalid '+msg)}

export function checkSlides(book){
  const used=new Set()
  const phrase=s=>typeof s==='string'&&s.trim().length>0&&s.length<=420
  for(const w of book.works){
    if(w.ink?.alt)check(Array.isArray(w.ink.alt)&&w.ink.alt.length===2&&w.ink.alt.every(phrase),'ink description')
    for(const {eventText} of w.tracks)if(eventText!==undefined){
      check(eventText&&typeof eventText==='object'&&!Array.isArray(eventText)&&
        Object.entries(eventText).every(([id,text])=>id&&phrase(text)),'event description')
    }
  }
  check(book.slides.length&&book.slides.length<=64,'slide count')
  for(const s of book.slides){
    const w=book.works.find(w=>w.id===s.work)
    check(w&&safe.test(s.id)&&!used.has(s.id),'slide reference')
    used.add(s.id)
    check(['title','body','chapter'].every(k=>typeof s[k]==='string'&&s[k].length<=420),'slide text')
    if(s.alt!==undefined)check(phrase(s.alt),'view description')
    if(s.crop){
      const [x,y,width,height]=s.crop
      check(s.crop.length===4&&width>0&&height>0&&s.crop.every(n=>integer(n,4096))&&
        x+width<=w.width&&y+height<=w.height,'crop')
    }
    check(!s.switchInk||w.ink,'palette switch')
    if(s.vector){
      check(s.vector.length<=w.tracks.length&&s.vector.every((v,i)=>!v||
        integer(v[0],w.tracks[i].max)&&typeof v[1]==='boolean'),'slide view')
    }
    for(const c of s.controls){
      check(c.tracks.length&&c.tracks.every(i=>integer(i,w.tracks.length-1)),'clock index')
      const first=w.tracks[c.tracks[0]]
      check(c.tracks.every(i=>w.tracks[i].rate===first.rate&&w.tracks[i].max===first.max),'clock group')
      if(c.cue!=null)check(integer(c.cue,first.max),'cue')
    }
  }
}

function trackFor(track,i,p){
  const [period,step]=p.schedule[i]
  if(track.denominator){
    const {values,max,rate,denominator}=track
    check(integer(denominator,0xffffffff)&&denominator>0&&integer(rate,1000)&&rate>0,'binding scale')
    check(track.finite&&integer(max,0xffffffff)&&(values?values.length===max+1&&
      values.every(n=>integer(n,denominator-1)):max<denominator),'binding range')
    return track
  }
  check(step===1,'loop step')
  return {...track,max:period-1,rate:p.hz}
}

export async function publish(to,score=talk){
  const out=resolve(to),assets=join(out,'assets')
  await mkdir(out,{recursive:true})
  await mkdir(assets) // never merge stale hashes with a subsequent edition
  const files={},entry={}
  async function emit(path,contents){
    const bytes=Buffer.from(contents)
    const result={path,size:bytes.length,sha:hash(bytes)}
    await writeFile(join(out,path),bytes)
    files[path]={bytes:result.size,gzip:gzipSync(bytes,{level:9}).length,sha256:result.sha}
    return result
  }
  const asset=(id,ext,bytes)=>emit('assets/'+id+'-'+hash(bytes).slice(0,16)+'.'+ext,bytes)
  const wasm=await read('../../experiments/living/lifeblood/life.wasm')
  const engine=await asset('life','wasm',wasm)
  const works=[],ids=new Set()
  let poster
  for(const {src,...work} of score.works){
    check(safe.test(work.id)&&!ids.has(work.id),'work name')
    ids.add(work.id)
    const pack=await read(src),decoded=gunzipSync(pack,{maxOutputLength:32*1024*1024})
    const p=await openProgram(wasm,decoded)
    const {width,height,hz}=p
    check(pack.length<=1024*1024&&p.clockCount===work.tracks.length,'work dimensions')
    if(work.ink)check(Object.keys(work.ink.changes).every(k=>integer(+k,p.palette.length-1)),'ink')
    const program=await asset(work.id,'qfp.gz',pack)
    program.raw=decoded.length
    const item={...work,tracks:work.tracks.map((t,i)=>trackFor(t,i,p)),program,width,height,hz}
    const view=playback(item,p)
    if(item.start)view.apply(0,item.start)
    const png=await sharp(view.frame(0).pixels,{raw:{width,height,channels:4}}).png({palette:true,dither:0}).toBuffer()
    item.poster=(await asset(work.id,'png',png)).path
    poster??=item.poster
    works.push(item)
  }
  const book={title:score.title,description:score.description,engine,works,slides:score.slides,poster}
  checkSlides(book)
  const examples={}
  if(works.some(w=>w.id==='station')){
    for(const [name,bytes] of Object.entries(recordings()))
      examples[name]=await asset(name,'queue.json',bytes)
  }
  const common={absWorkingDir:source,bundle:true,write:false,format:'esm',target:'es2022',
    minify:true,legalComments:'none',charset:'utf8'}
  const author={...common,define:{AUTHORING:'true',RECORDINGS:JSON.stringify(examples)}}
  const web=await build({...author,entryPoints:['stage.mjs','painting.mjs','figure.mjs'],
    outdir:assets,entryNames:'[name]-[hash]',chunkNames:'part-[hash]',splitting:true,metafile:true})
  for(const file of web.outputFiles){
    const path=relative(out,file.path)
    const {entryPoint}=web.metafile.outputs[relative(source,file.path)]
    if(entryPoint)entry[basename(entryPoint,'.mjs')]=path
    await emit(path,file.contents)
  }
  const offline=await build({...common,define:{AUTHORING:'false'},entryPoints:['stage.mjs']})
  const editing=await build({...author,entryPoints:['stage.mjs']})
  const style=await asset('stage','css',(await transform(String(await read('stage.css')),{loader:'css',minify:true})).code)
  const license=await emit('license.txt',String(await read('../../LICENSE'))+'\n'+String(await read('../../BLOOD-LICENSE.txt')))
  const script=await asset('portable','txt',offline.outputFiles[0].contents)
  const workshop=await asset('workshop','txt',editing.outputFiles[0].contents)
  function imports(src){
    const list=web.metafile.outputs[relative(source,join(out,src))].imports
    return list.filter(item=>item.kind==='import-statement').map(item=>relative(out,resolve(source,item.path)))
  }
  const player=(src,base='')=>({
    stylesheet:'<link rel="stylesheet" href="'+base+style.path+'">'+
      imports(src).map(file=>'<link rel="modulepreload" href="'+base+file+'">').join(''),
    script:'<script type="module" src="'+base+src+'"></script>'})
  await emit('index.html',page({...book,export:{style,license,script,workshop}},player(entry.stage)))
  await mkdir(join(out,'painting'))
  await emit('painting/index.html',page({...book,slides:book.slides.map(({work,id,title})=>({
    id,work,title,body:''
  }))},{wall:true,...player(entry.painting,'../')}).replace(/^[ \t]+$/gm,''))
  const report={version:1,engine,works,poster,entry,files}
  await writeFile(join(out,'edition.json'),JSON.stringify(report,null,2)+'\n')
  return report
}
if(import.meta.main){
  if(!process.argv[2])throw Error('Supply a new output directory')
  const {files}=await publish(process.argv[2])
  console.table(Object.entries(files).map(([file,{bytes,gzip}])=>({file,bytes,gzip})))
}
