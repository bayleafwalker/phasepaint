import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {join} from 'node:path'
import {painting} from './panorama/painting.mjs'
import {basicMole} from './edition.mjs'
import {packMedia,spatialMedia} from './media/index.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
export function graphicsSource(){
  return ['../wasm.js','../web/runtime.js','../web/night.js','../web/device.js']
    .map(read).join('\n')+'\nexport {openDevice,scanout}\n'
}
export async function build(out){
  mkdirSync(join(out,'media'),{recursive:true})
  const put=(name,data)=>writeFileSync(join(out,name),data)
  mkdirSync(join(out,'panorama'),{recursive:true})
  for(const name of ['index','parallel','worker','quality'])put('panorama/'+name+'.mjs',read('panorama/'+name+'.mjs'))
  put('fjord.pp',await packMedia(gzipSync(painting(),{level:9})))
  put('bench-parallel.html',read('bench-parallel.html'))
  put('fjord.html',read('fjord.html'))
  put('fjord.css',read('fjord.css'))
  const life='../experiments/living/lifeblood/'
  for(const name of ['core.mjs','indexed.mjs','request.mjs','media/index.mjs','media/record.mjs','host.mjs','element.mjs','index.html'])
    put(name,read(name))
  for(const name of ['program.mjs','life.wasm'])put(name,read(life+name))
  put('webgl.mjs',graphicsSource())
  for(const [name,src] of Object.entries({'cycle.wasm':'../blood.wasm','pack.wasm':'../web/runtime.wasm',
    'night.txt':'../experiments/giga/plate.frag','LICENSE':'../LICENSE','BLOOD-LICENSE.txt':'../BLOOD-LICENSE.txt'}))
    put(name,read(src))
  put('base.pp',await packMedia(basicMole(read(life+'programs/north-mole.qfp.gz')),{title:'North Mole',clocks:['turn','swell']}))
  put('north-mole.pp',await packMedia(read(life+'programs/north-mole.qfp.gz'),{title:'North Mole',clocks:['turn','swell']}))
  put('light.pp',await packMedia(read('../experiments/longform/demo.qfp.gz'),{title:'The Passing Light'},{indexedHint:true}))
  for(const [id,title] of [['mail','The Night Mail'],['field','Drifting Static']])
    put(id+'.pp',await packMedia(spatialMedia(id),{title}))
}
if(import.meta.main)await build(process.argv[2])
