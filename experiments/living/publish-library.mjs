import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {collect} from './collection.mjs'
import {glasswater} from './crossing/glasswater.mjs'
import {beacon} from './beacon.mjs'
import {ferry} from './ferry/scene.mjs'
import {binding,locationFor} from './library.mjs'

const dir=process.argv[2]
if(!dir)throw Error('Choose a fresh output directory')
const file=path=>readFile(new URL(path,import.meta.url))
const scenes=[JSON.parse(await file('scene.json')),beacon(),ferry(),glasswater()]
const registry={}
for(const scene of scenes)
  registry[scene.id]=await binding(scene,await file(locationFor(scene.id)))
const bundle=await collect(scenes)
await mkdir(dir)
await writeFile(join(dir,'paintings.living'),bundle,{flag:'wx'})
await writeFile(join(dir,'programs.json'),JSON.stringify(registry,null,2)+'\n',{flag:'wx'})
