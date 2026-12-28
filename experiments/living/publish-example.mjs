import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {beacon} from './beacon.mjs'
import {collect,readCollection} from './collection.mjs'
import {reviewReport} from './review.mjs'
import {compileNative} from './native.mjs'
import {verifyRelease} from './release.mjs'
import {pack} from './bundle.mjs'
import {generateLayer} from './generate.mjs'

// Offline only. Produce the same bundle the browser exports.
const dir=process.argv[2]
if(!dir)throw Error('Pass a fresh output directory')
const source=JSON.parse(await readFile(new URL('scene.json',import.meta.url)))
const bundle=await collect([source,beacon()])
const outputs=new Map([['collection.living',bundle]])
for(const scene of await readCollection(bundle)){
  const review=reviewReport(scene)
  if(!review.ok)throw Error(scene.id+' failed layer review')
  const replay=await verifyRelease(scene,await pack(scene))
  const generated=scene.layers.filter(l=>l.kind==='ripple').map(l=>generateLayer(scene,l.id))
  outputs.set(scene.id+'.json',JSON.stringify(scene,null,2)+'\n')
  outputs.set(scene.id+'.review.json',JSON.stringify({review,replay},null,2)+'\n')
  outputs.set(scene.id+'.generated.json',JSON.stringify(generated)+'\n')
  outputs.set(scene.id+'.qfp.gz',compileNative(scene))
}
await mkdir(dir)
for(const [name,bytes] of outputs)await writeFile(join(dir,name),bytes,{flag:'wx'})
