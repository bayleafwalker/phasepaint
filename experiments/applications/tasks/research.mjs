import {readFile,stat,mkdir,writeFile,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {score} from './score.mjs'
import {briefs} from './briefs.mjs'
import {aggregate} from './study.mjs'
import {checksum,readKit} from './materials.mjs'
import {validate} from '../../living/validate.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'
import {render} from '../../living/render.mjs'

async function read(path,max=1024**2){
  const info=await stat(path)
  if(!info.isFile()||info.size>max)throw Error('Invalid file size '+path)
  return readFile(path)
}
export async function prepare(folder,dirs){
  if(!process.env.PLAYER)throw Error('Set PLAYER to native Blood')
  if(dirs.length!==3 || new Set(await Promise.all(dirs.map(d=>realpath(d)))).size!==3)
    throw Error('Supply three distinct submission directories')
  const wasm=await read(new URL('../../living/lifeblood/life.wasm',import.meta.url))
  const tasks=[],scores=[]
  for(const {id} of briefs){
    const packs=[],marks=[]
    for(const dir of dirs){
      const file=join(dir,id+'.json')
      let bytes
      try{
        const info=await stat(file)
        if(!info.isFile())throw Error('Expected file '+file)
        bytes=info.size>2048?Buffer.alloc(2049):await read(file,2048)
      }catch(e){
        if(e.code!=='ENOENT')throw e
        marks.push({status:'missing'});packs.push(null);continue
      }
      const result=score(id,bytes)
      const mark={pass:result.pass,points:result.points,status:'invalid'}
      marks.push(mark)
      let scene
      try{
        scene=validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
        if(scene.width!==16||scene.height!==12||scene.version!==2||scene.clocks.length!==2||
          scene.clocks[0].id!=='tide'||scene.clocks[1].id!=='watch')throw Error('Wrong stage')
      }catch{packs.push(null);continue}
      // Include renderable mechanical failures for independent aesthetic judgement.
      const bytesOut=execFileSync(process.env.PLAYER,['--compile','144'],{
        input:JSON.stringify(scene),timeout:10000,maxBuffer:1024**2})
      const raw=gunzipSync(bytesOut,{maxOutputLength:24576})
      const painter=await openProgram(wasm,raw)
      for(let i=0;i<8;i++)for(let j=0;j<8;j++){
        const frame=painter.drawPhases([[i,8],[j,8]])
        if(!Buffer.from(frame).equals(Buffer.from(render(scene,{tide:[i,8],watch:[j,8]}))))
          throw Error('Compiled pixels differ in '+id)
      }
      mark.status='renderable'
      packs.push(raw.toString('base64'))
    }
    if(marks.every(m=>m.status==='missing'))continue
    scores.push({id,marks})
    tasks.push({id,packs})
  }
  const bytes=Buffer.from(JSON.stringify({version:1,tasks}))
  const {revision}=await readKit(bytes)
  await mkdir(folder)
  await writeFile(join(folder,'kit.json'),bytes,{flag:'wx'})
  await writeFile(join(folder,'private-scores.json'),JSON.stringify({revision,scores},null,2),{flag:'wx'})
  return scores
}

export async function report(files,kitPath){
  const rows=[]
  for(const file of files)rows.push(JSON.parse(await read(file,256*1024)))
  let materials
  if(kitPath){
    materials=await readKit(await read(kitPath))
    if(rows[0]?.mode!=='harbour'||materials.revision!==rows[0].revision)throw Error('Wrong review kit')
  }
  if(rows[0]?.mode==='artist'){
    const digest=await checksum(await read(new URL('../../living/ferry/last-ferry.qfp.gz',import.meta.url)))
    if(rows[0].revision!==digest)throw Error('Different Last Ferry revision')
  }
  return aggregate(rows,materials?.kit)
}
export async function standalone(path){
  const local=file=>read(new URL(file,import.meta.url))
  const page=(await local('study.html')).toString()
  const assets={}
  for(const name of ['../../living/lifeblood/life.wasm','../../living/ferry/last-ferry.qfp.gz'])
    assets[name]=(await local(name)).toString('base64')
  const sources=['../../living/lifeblood/program.mjs','figures.mjs','art.mjs','briefs.mjs',
    'materials.mjs','study.mjs','study-page.mjs']
  const chunks=[]
  for(const name of sources){
    const body=(await local(name)).toString().replace(/^import .*$/gm,'')
    if(/<\/script/i.test(body))throw Error('Unexpected closing tag')
    chunks.push(body)
  }
  const inline='<script type="module">globalThis.embeddedStudy='+JSON.stringify(assets)+'\n'+
    chunks.join('\n')+'\n</script>'
  const locked=page.replace('<title>',`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"><title>`)
  const html=locked.replace('<script type="module" src="study-page.mjs"></script>',()=>inline)
  const notices=[await local('../../../LICENSE'),await local('../../../BLOOD-LICENSE.txt')].join('\n')
  await writeFile(path,html+'\n<!--\n'+notices+'\n-->\n',{flag:'wx'})
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [op,...args]=process.argv.slice(2)
  if(op==='standalone')await standalone(args[0])
  else if(op==='prepare'){
    const scores=await prepare(args[0],args.slice(1))
    console.log(scores.length+' briefs, '+scores.flatMap(t=>t.marks).filter(m=>m.status==='renderable').length+' renderable entries')
  }else if(op==='report'){
    const kit=args[0]==='--kit'?args.splice(0,2)[1]:undefined
    console.log(JSON.stringify(await report(args,kit),null,2))
  }else throw Error('Use standalone NEW.html, prepare NEW_DIR A B C or report [--kit KIT] RESPONSE...')
}
