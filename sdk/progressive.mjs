// Publish a complete moving base, a byte-exact full edition and an LFR1 upgrade.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {buildLayers} from './build.mjs'
import {openMedia,packMedia} from './media/index.mjs'
import {openEdition} from './request.mjs'
import {applyRevision} from './revision.mjs'

const transport=fileURLToPath(new URL('../blood-native/transport/',import.meta.url))
const life=readFileSync(new URL('../experiments/living/lifeblood/life.wasm',import.meta.url))
async function validated(path){
  if(statSync(path).size>36*1024*1024)throw RangeError('Oversized edition')
  const wire=readFileSync(path)
  const scene=await openEdition(wire,{life})
  let work
  try{
    if(scene.info.profile!=='layers')throw Error('Expected layered media')
    const {maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans}=scene.info.cost
    work={maxSpans,maxSourceWrites,maxWakeEdges,maxWakeSpans}
    const view=await scene.createRenderer()
    try{view.draw({sample:0n})}finally{view.close()}
  }finally{scene.close()}
  return {...await openMedia(wire),work}
}

export async function publishLayers(base,detail,out,{worker=false}={}){
  const first=await validated(base),last=await validated(detail)
  if(['width','height','hz','title'].some(k=>first[k]!==last[k])||
    first.clocks.join(',')!==last.clocks.join(','))throw Error('Incompatible edition')
  const {title,clocks}=first
  const opening=await packMedia(gzipSync(first.bytes,{level:9}),{title,clocks})
  const full=await packMedia(last.bytes,{title,clocks})
  const dir=mkdtempSync(join(tmpdir(),'pp-delta-'))
  let delta
  try{
    writeFileSync(join(dir,'old'),first.bytes)
    writeFileSync(join(dir,'new'),last.bytes)
    // Let the same zlib build choose and reproduce the LFR1 gzip recipe.
    execFileSync('python3',['-B','-c',`
from pathlib import Path
import revision, sys
root=Path(sys.argv[1])
def member(name):
    return revision.encode((root/name).read_bytes(), 1, bytes.fromhex("1f8b08000000000002ff"))
(root/'change').write_bytes(revision.make(member('old'), member('new')))
`,dir],{cwd:transport,stdio:'inherit'})
    delta=readFileSync(join(dir,'change'))
  }finally{rmSync(dir,{recursive:true,force:true})}
  const pin=createHash('sha256').update(delta).digest('hex')
  const restored=await applyRevision(first.bytes,delta,pin)
  if(!Buffer.from(full).equals(await packMedia(restored,{title,clocks})))
    throw Error('Upgrade did not reproduce the full edition')
  const compressed=gzipSync(full,{level:9}).length
  const readerGzip=gzipSync(readFileSync(join(transport,'revision.mjs')),{level:9}).length
  const workerGzip=worker?gzipSync(readFileSync(new URL('./upgrade-worker.mjs',import.meta.url)),{level:9}).length:0
  const usePatch=delta.length+readerGzip+workerGzip<compressed
  const basePin=createHash('sha256').update(opening).digest('hex')
  const fullPin=createHash('sha256').update(full).digest('hex')
  const attrs=usePatch?' detail-patch="./detail.lfr" detail-pin="'+pin+'" detail-base="'+basePin+'" detail-full="'+fullPin+'"':''
  mkdirSync(out)
  buildLayers(out)
  const put=(name,data)=>writeFileSync(join(out,name),data)
  put('base.pp',opening)
  put('detail.pp',full)
  if(usePatch)put('detail.lfr',delta)
  put('index.html',`<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Phasepaint · Progressive playback</title>
<style>phase-paint,canvas{display:block;max-width:100%}</style>
<script type="module" src="./element.mjs"></script>
<phase-paint portable src="./base.pp" detail-src="./detail.pp" detail-work='${JSON.stringify(last.work)}'${attrs}${usePatch&&worker?' detail-worker':''} autoplay></phase-paint>
</html>
`)
  return {baseWork:first.work,detailWork:last.work,opening:opening.length,full:full.length,gzipFull:compressed,patch:delta.length,readerGzip,workerGzip,usePatch}
}
if(import.meta.main){
  const worker=process.argv[2]==='--worker'
  const args=process.argv.slice(worker?3:2)
  if(args.length!==3)throw Error('Usage: node sdk/progressive.mjs [--worker] BASE FULL NEW_DIRECTORY')
  console.log(await publishLayers(...args,{worker}))
}
