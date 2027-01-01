// Bundle the fixed SDK module graph. No input from a painting enters source code.
import {mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {makeTransfer} from '../experiments/living/lifeblood/program.mjs'
import {bindSession} from './playback-core.mjs'
import {openEdition} from './request.mjs'
import {posix,dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'

const read=name=>readFileSync(new URL(name,import.meta.url))
const life='../experiments/living/lifeblood/'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const cap=64*1024*1024
function checkList(entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>128)throw Error('Expected 1–128 entries')
}
async function shelf(entries,life,indexed,directory,regional){
  const cuts=regional?[]:undefined
  checkList(entries)
  const rows=[],keys=new Set(),blocks=[],views=[]
  let total=0
  for(const [i,{key,src,view}] of entries.entries()){
    if(typeof key!=='string'||!key.length||!key.isWellFormed()||key.length>128||keys.has(key))throw Error('Invalid collection key')
    keys.add(key)
    if(!(src instanceof Uint8Array)||src.length>36*1024*1024||
      (view!=null&&(!(view instanceof Uint8Array)||view.length>3632)))throw Error('Invalid collection member')
    total+=src.length+(view?.length??0)
    if(total>cap)throw Error('Collection exceeds 64 MiB')
    const data=Buffer.from(src),camera=view==null?null:Buffer.from(view)
    const scene=await openEdition(data,{life,indexed})
    try{
      if(camera)scene.preflightPlayback(scene.restore(camera))
      if(cuts){
        if(!scene.info.coverage)throw Error('Missing regional coverage')
        cuts.push({coverage:scene.info.coverage,bytes:data.length})
      }
      if(directory){
        const {width,height}=scene.info.coverage??scene.info
        const outputWidth=Math.min(width,1280,Math.max(1,Math.round(width*720/height)))
        const outputHeight=Math.min(height,720,Math.max(1,Math.round(height*1280/width)))
        const view=camera??scene.save(scene.fitPlayback({sample:0n,viewport:scene.info.coverage,outputWidth,outputHeight}).request)
        views.push([i,Buffer.from(view).toString('base64')])
      }
    }
    finally{scene.close()}
    rows.push([key,hash(data),camera?hash(camera):null])
    // Compress outside the PP01 identity. Different gzip encoders can
    // then share exact cameras, positions and the native collection ID.
    const compressed=cuts?gzipSync(data,{level:9}):data
    const stored=compressed.length<data.length?compressed:data
    blocks.push('<script type="application/octet-stream" id="media'+i+'">'+stored.toString('base64')+'</script>')
    if(camera)blocks.push('<script type="application/octet-stream" id="camera'+i+'">'+camera.toString('base64')+'</script>')
  }
  const id=hash(JSON.stringify(['Phasepaint collection 1',rows]))
  if(directory){
    mkdirSync(directory)
    for(const [i,{src,view}] of entries.entries()){
      writeFileSync(resolve(directory,i+'.pp'),src)
      if(view)writeFileSync(resolve(directory,i+'.pr'),view)
    }
    if(cuts)writeFileSync(resolve(directory,'regions.json'),JSON.stringify({version:1,id,cuts}))
    writeFileSync(resolve(directory,'start.json'),JSON.stringify({version:1,id,current:0,views}))
    writeFileSync(resolve(directory,'collection.json'),JSON.stringify({id,rows}))
  }
  const manifest=Buffer.from(JSON.stringify({id,rows,cuts})).toString('base64')
  return `<fieldset id="shelf" disabled>
<label>Collection <select id="collection"></select></label>
<button id="positions">Save positions</button>
<label>Resume positions <input type="file" id="resumeCollection"></label>
</fieldset><output id="collectionStatus" role="status"></output>
<script type="application/octet-stream" id="manifest">${manifest}</script>${blocks.join('\n')}`
}
export async function offline(painting,view,{spatial=false,compact=false,collection,directory,regions,take,timeUs}={}){
  if(timeUs!==undefined&&take===undefined)throw Error('Time requires a take')
  if(take!==undefined){
    if(!(painting instanceof Uint8Array)||painting.length>36*1024*1024||
      !(take instanceof Uint8Array)||take.length>8*1024*1024||
      view!=null||compact||collection||directory||regions||spatial||
      ['PI01','PS01'].includes(Buffer.from(painting.subarray(0,4)).toString()))
      throw Error('A take requires a single CPU painting without a saved view')
    painting=Buffer.from(painting)
    take=Buffer.from(take)
  }
  if(compact&&(!painting||spatial||collection||regions))throw Error('Compact export requires a single painting')
  let profile
  if(regions){
    if(collection||painting||spatial)throw Error('Use one region source')
    const {openRegions,collectRegions}=await import('./panorama/regions.mjs')
    const bytes=regions.source
    if(!(bytes instanceof Uint8Array)||bytes.length>8*1024*1024)throw Error('Invalid PI01 file')
    const data=new Uint8Array(bytes)
    const book=await openRegions({length:data.length,read:(at,n)=>data.subarray(at,at+n)})
    collection=await collectRegions(book,regions.views)
  }
  const wasm=read(life+'life.wasm'),indexed=read('../web/runtime.wasm')
  if(view&&!painting)throw Error('A saved view requires its painting')
  let archive,opening
  if(painting&&['PI01','PS01'].includes(Buffer.from(painting.subarray(0,4)).toString())){
    if(collection||spatial)throw Error('Supply only a shared archive')
    const {openRegions}=await import('./panorama/regions.mjs')
    archive=Buffer.from(painting)
    const book=await openRegions({length:archive.length,read:(at,n)=>archive.subarray(at,at+n)})
    if(view){
      if(!(view instanceof Uint8Array)||view.length<48||view.length>3632)throw Error('Invalid PR01 size')
      opening=Buffer.from(view)
      view=null
      const viewport=Object.fromEntries(['x','y','width','height'].map((k,i)=>[k,opening.readUInt32LE(20+i*4)]))
      const cut=await book.region({viewport,outputWidth:1,outputHeight:1})
      const scene=await openEdition(cut.media)
      try{scene.preflight(scene.restore(opening))}finally{scene.close()}
    }
    painting=null
  }
  if(painting){
    const scene=await openEdition(painting,{life:wasm,indexed,backend:spatial?()=>{throw Error("Browser required")}:undefined})
    profile=scene.info.profile
    if(take)bindSession(scene,{take,timeUs},error=>{throw error}).close()
    else try{
      if(compact&&!['layers','indexed'].includes(profile))throw Error('Compact export requires a layered or indexed painting')
      if(view){
        const initial=scene.restore(view)
        scene.preflight?.(initial)
      }
    }
    finally{scene.close()}
  }
  function moduleSource(name){
    return read((name==='program'?life:'')+name+'.mjs').toString()
      .replace(/'(\.\.?\/[^']+?)\.mjs'/g,(_,path)=>"'pp/"+posix.join(posix.dirname(name),path)+"'")
  }
  const imports={},sources={}
  const common=['request','probe','media/index','media/record','panorama/index',
    ...(collection||archive?['panorama/coverage']:[]),...(archive?['panorama/regions']:[])]
  const compactBlood=compact&&!archive
  const names=compactBlood?['request','probe','media/index','media/record','core','program',
    ...(profile==='indexed'?['indexed']:[])]:compact?common:[...common,'core','indexed','program']
  if(take)names.push('take','playback-core')
  for(const name of names){
    let source=moduleSource(name)
    // Keep source commentary out of the compact reader. Restrict this
    // transform to plain modules with no template literals.
    if(compact&&['media/index','core','indexed'].includes(name)&&!source.includes('`'))source=source.replace(/^ *\/\/ .*\n/gm,'')
    if(take||compact||archive&&common.includes(name))sources['pp/'+name]=source
    if(take||compact)continue
    imports['pp/'+name]='data:text/javascript;base64,'+Buffer.from(source).toString('base64')
  }
  if(spatial){
    const {graphicsSource}=await import('./build.mjs')
    imports['pp/graphics']='data:text/javascript;base64,'+Buffer.from(graphicsSource()).toString('base64')
  }
  if(collection&&(painting||spatial))throw Error('Use a standalone CPU collection')
  const archiveShelf=(payload,start)=>`<fieldset id="shelf" disabled>
<label>Region <select id="regions"></select></label>
<button id="saveArchive">Save painting</button></fieldset>
<script type="application/octet-stream" id="archive">${payload}</script>
<script type="application/octet-stream" id="opening">${start}</script>`
  const template=compact==='template'
  const embedded={
    fileVisibility:'',
    shelf:archive&&!compact?archiveShelf(archive.toString('base64'),''):collection?await shelf(collection,wasm,indexed,directory,!!regions):'',
    plannerStyles:archive?read('offline-coverage.css').toString():'',
    planner:archive?read('offline-coverage.html').toString():'',
    library:archive?read('offline-coverage.js').toString()+'\n'+read('offline-archive.js').toString():collection?read('offline-collection.js').toString():'',
    cycle:spatial?read('../blood.wasm').toString('base64'):'',
    plate:spatial?read('../experiments/giga/plate.frag').toString('base64'):'',
    modules:JSON.stringify({imports}),life:wasm.toString('base64'),
    indexed:indexed.toString('base64'),
    painting:template&&compactBlood?'@@payload@@':painting?Buffer.from(painting).toString('base64'):'',
    view:template&&compactBlood?'@@opening@@':view?Buffer.from(view).toString('base64'):'',
    license:['../LICENSE','../BLOOD-LICENSE.txt'].map(n=>read(n).toString()
      .replaceAll('&','&amp;').replaceAll('<','&lt;')).join('\n')
  }
  function bootstrap(entry){
    const runtime=gzipSync(JSON.stringify({sources,entry}),{level:9}).toString('base64')
    return read('offline-bootstrap.js').toString().replace('@@runtime@@',runtime)
  }
  if(take){
    if(profile!=='indexed')delete sources['pp/indexed']
    if(profile!=='layers')sources['pp/program']=`export const transfer=(${makeTransfer})()
export function openProgram(){throw RangeError('This reader has no layered decoder')}`
    if(profile==='layers'||profile==='indexed')delete sources['pp/panorama/index']
    const decoder=bytes=>gzipSync(bytes,{level:9}).toString('base64')
    const parts={...embedded,life:profile==='layers'?decoder(wasm):'',
      indexed:profile==='indexed'?decoder(indexed):'',take:take.toString('base64'),time:String(timeUs??0n),
      bootstrap:bootstrap(read('offline-take.js').toString())}
    return read('offline-take.html').toString().replace(/@@(\w+)@@/g,(_,key)=>parts[key])
  }
  const source=read('offline.html').toString()
  const render=parts=>source.replace(/@@(\w+)@@/g,(_,key)=>parts[key])
  function bundle(options,wasm){
    const page=render({...embedded,plannerStyles:'',planner:'',fileVisibility:' hidden',
      life:'',indexed:'',modules:'',...options,
      library:options.library+'\n'+read('offline-delivery.js').toString()})
    const [markup,code]=page.split('<script type=importmap></script>\n<script type=module>')
    if(!code?.endsWith('</script>\n</html>\n'))throw Error('Invalid offline reader entry')
    const entry=code.slice(0,code.lastIndexOf('</script>'))
    const head=wasm?markup:markup.replace("'wasm-unsafe-eval' ",'')
    return head+'<script>'+bootstrap(entry)+'</script>\n</html>\n'
  }
  if(compactBlood){
    // Identical runtime bytes for every painting in a profile. No media
    // enters the executable module graph, including titles and clocks.
    const layers=profile==='layers'
    if(!layers)sources['pp/program']=`export const transfer=(${makeTransfer})()
export function openProgram(){throw RangeError('This reader supports indexed media only')}`
    const decoder=gzipSync(layers?wasm:indexed,{level:9}).toString('base64')
    return bundle({
      painting:'',view:'',
      shelf:`<script type="application/octet-stream" id="decoder" data-profile="${profile}">${decoder}</script>
<section><button id="recover">Save painting</button></section>
<script type="application/octet-stream" id="payload">${embedded.painting}</script>
<script type="application/octet-stream" id="opening">${embedded.view}</script>`,
      library:read('offline-single.js').toString()
    },true)
  }
  if(archive){
    // Build the reader from fixed SDK sources. Never serialize the live
    // planner DOM, the original directory or any unselected pages.
    sources['pp/core']=moduleSource('panorama/reader')
    const reader=bundle({library:read('offline-archive.js').toString(),
      shelf:archiveShelf('@@selection@@','@@opening@@')},false)
    if(template)return reader.replace('@@selection@@','@@payload@@')
    const parts=reader.split(/@@(?:selection|opening)@@/)
    if(parts.length!==3)throw Error('Invalid reader template')
    if(opening||compact)return parts[0]+archive.toString('base64')+parts[1]+(opening?.toString('base64')??'')+parts[2]
    const plannerTemplate=gzipSync(JSON.stringify(parts),{level:9}).toString('base64')
    embedded.shelf+='<script type="application/octet-stream" id="readerTemplate">'+plannerTemplate+'</script>'
  }
  return render(embedded)
}
if(import.meta.main&&['--regions','--archive'].includes(process.argv[2])){
  const [pi,list,out,directory,...extra]=process.argv.slice(3)
  const archive=process.argv[2]==='--archive'
  if(!out||extra.length||archive&&directory)throw Error(archive?
    'Usage: node sdk/offline.mjs --archive source.pi views.json output.ps':
    'Usage: node sdk/offline.mjs --regions source.pi views.json reader.html [new-directory]')
  for(const [path,max] of [[pi,8*1024*1024],[list,1048576]]){
    const stat=statSync(path)
    if(!stat.isFile()||stat.size>max)throw Error('Invalid region input')
  }
  const regions={source:readFileSync(pi),views:JSON.parse(readFileSync(list,'utf8'))}
  if(archive){
    const {openRegions}=await import('./panorama/regions.mjs')
    const data=regions.source
    const book=await openRegions({length:data.length,read:(at,n)=>data.subarray(at,at+n)})
    checkList(regions.views)
    const result=await book.archive(regions.views.map(v=>v.request.viewport))
    writeFileSync(out,result)
  }else writeFileSync(out,await offline(null,null,{regions,directory}))
}else if(import.meta.main&&process.argv[2]==='--collection'){
  const [list,out,directory,...extra]=process.argv.slice(3)
  if(!list||!out||extra.length)throw Error('Usage: node sdk/offline.mjs --collection list.json reader.html [new-directory]')
  if(statSync(list).size>1048576)throw Error('Oversized collection list')
  const entries=JSON.parse(readFileSync(list,'utf8'))
  checkList(entries)
  let left=cap
  function asset(name,limit){
    const path=resolve(dirname(list),name)
    const stat=statSync(path)
    if(!stat.isFile()||stat.size>limit||stat.size>left)throw Error('Invalid collection asset '+name)
    left-=stat.size
    return readFileSync(path)
  }
  const collection=entries.map(({key,src,view})=>({key,src:asset(src,36*1024*1024),view:view==null?null:asset(view,3632)}))
  writeFileSync(out,await offline(null,null,{collection,directory}))
}else if(import.meta.main&&process.argv[2]==='--take'){
  const [out,painting,take,time='0',...extra]=process.argv.slice(3)
  if(!take||extra.length||!/^\d{1,20}$/.test(time))
    throw Error('Usage: node sdk/offline.mjs --take reader.html painting.pp recording.tk [microseconds]')
  for(const [path,max] of [[painting,36],[take,8]]){
    const stat=statSync(path)
    if(!stat.isFile()||stat.size>max*1024*1024)throw Error('Invalid timed input')
  }
  writeFileSync(out,await offline(readFileSync(painting),null,{take:readFileSync(take),timeUs:BigInt(time)}))
}else if(import.meta.main){
  const spatial=process.argv[2]==='--spatial'
  const compact=process.argv[2]==='--compact'
  const [out,painting,view,...extra]=process.argv.slice(spatial||compact?3:2)
  if(!out||extra.length)throw Error('Usage: node sdk/offline.mjs [--spatial|--compact] reader.html [painting.pp [view.pr]]')
  writeFileSync(out,await offline(painting&&readFileSync(painting),view&&readFileSync(view),{spatial,compact}))
}
