import {mkdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
const out=process.argv[2]
mkdirSync(join(out,'media'),{recursive:true})
for(const [dir,files] of [
  ['./',['edition.mjs','resident.mjs','base.mjs','gallery.mjs','gallery-worker.mjs','watch.mjs','index.html','hearth.css']],
  ['../',['core.mjs','host.mjs','media/index.mjs']],
  ['../../experiments/living/lifeblood/',['program.mjs','life.wasm']],
  ['../../',['LICENSE','BLOOD-LICENSE.txt']]
]) for(const file of files)copyFileSync(new URL(dir+file,import.meta.url),join(out,file))
