import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {join} from 'node:path'
import {packRegions,splitRegions} from './panorama/regions.mjs'
import {painting} from './panorama/painting.mjs'
import {openEdition} from './request.mjs'
import {compileTake} from './take.mjs'
import {basicMole} from './edition.mjs'
import {packMedia,spatialMedia} from './media/index.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
export function graphicsSource(){
  return ['../wasm.js','../web/runtime.js','../web/night.js','../web/device.js']
    .map(read).join('\n')+'\nexport {openDevice,scanout}\n'
}
export function buildLayers(out){
  mkdirSync(join(out,'media'),{recursive:true})
  const put=(name,data)=>writeFileSync(join(out,name),data)
  const life='../experiments/living/lifeblood/'
  for(const name of ['core.mjs','probe.mjs','playback.mjs','recording-gallery.mjs','gallery-store.mjs','playback-pool.mjs','playback-worker.mjs','playback-session.mjs','playback-core.mjs','inflate-worker.mjs','upgrade-worker.mjs','request.mjs','take.mjs','media/index.mjs','media/record.mjs','host.mjs','element.mjs','collection.mjs'])
    put(name,read(name))
  for(const name of ['program.mjs','large.mjs','life.wasm'])put(name,read(life+name))
  for(const name of ['LICENSE','BLOOD-LICENSE.txt'])put(name,read('../'+name))
  put('revision.mjs',read('../blood-native/transport/revision.mjs'))
}
export async function build(out){
  buildLayers(out)
  const put=(name,data)=>writeFileSync(join(out,name),data)
  mkdirSync(join(out,'panorama'),{recursive:true})
  for(const name of ['index','parallel','worker','quality','regions','coverage'])put('panorama/'+name+'.mjs',read('panorama/'+name+'.mjs'))
  const indexed=await packRegions(painting())
  put('fjord.pi',indexed)
  for(const [folder,groupPages] of [['fjord-pages',1],['fjord-groups',6]]){
    mkdirSync(join(out,folder),{recursive:true})
    for(const [name,data] of await splitRegions(indexed,{groupPages}))put(folder+'/'+name,data)
  }
  put('fjord.pp',await packMedia(gzipSync(painting(),{level:9})))
  put('bench-parallel.html',read('bench-parallel.html'))
  put('fjord.html',read('fjord.html'))
  put('fjord.css',read('fjord.css'))
  const life='../experiments/living/lifeblood/'
  for(const name of ['indexed.mjs','index.html'])
    put(name,read(name))
  put('webgl.mjs',graphicsSource())
  for(const [name,src] of Object.entries({'cycle.wasm':'../blood.wasm','pack.wasm':'../web/runtime-fast.wasm',
    'night.txt':'../experiments/giga/plate.frag'}))
    put(name,read(src))
  put('base.pp',await packMedia(basicMole(read(life+'programs/north-mole.qfp.gz')),{title:'North Mole',clocks:['turn','swell']}))
  const mole=await packMedia(read(life+'programs/north-mole.qfp.gz'),{title:'North Mole',clocks:['turn','swell']})
  put('north-mole.pp',mole)
  const scene=await openEdition(mole,{life:read(life+'life.wasm')})
  try{
    const full={outputWidth:96,outputHeight:48}
    put('north-mole.tk',compileTake(scene,[
      {us:0,request:full},
      {us:4000000,request:{...full,viewport:{x:48,y:0,width:48,height:24}}},
      {us:8000000,request:{...full,viewport:{x:5,y:23,width:48,height:24},phases:{turn:[2,5]}}},
      {us:12000000,request:{...full,phases:{turn:[2,5],swell:[1,3]}}},
      {us:16000000,request:full}
    ]))
    put('take.html',read('take.html'))
  }finally{scene.close()}
  put('light.pp',await packMedia(read('../experiments/longform/demo.qfp.gz'),{title:'The Passing Light'},{indexedHint:true}))
  for(const [id,title] of [['mail','The Night Mail'],['field','Drifting Static']])
    put(id+'.pp',await packMedia(spatialMedia(id),{title}))
}
if(import.meta.main)await build(process.argv[2])
