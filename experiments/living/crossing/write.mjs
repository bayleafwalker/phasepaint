// The same source can be opened in the editor or passed directly to --compile.
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pack} from '../bundle.mjs'
import {glasswater,drivers} from './glasswater.mjs'
const scene=glasswater(),dir=process.argv[2]
if(!dir)throw Error('node write.mjs NEW_DIRECTORY')
const source=await pack(scene)
mkdirSync(dir)
writeFileSync(join(dir,'glasswater.living'),source)
writeFileSync(join(dir,'glasswater.json'),JSON.stringify({scene,drivers}))
