import {build} from '../build.mjs'
import {mkdtempSync,copyFileSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
export async function publish(out){
  const work=mkdtempSync(join(tmpdir(),'pp-tour-'))
  try{
    await build(work)
    mkdirSync(join(out,'media'),{recursive:true})
    for(const name of ['core.mjs','media/index.mjs','program.mjs','host.mjs','mail.pp','webgl.mjs','cycle.wasm','night.txt','LICENSE','BLOOD-LICENSE.txt'])
      copyFileSync(join(work,name),join(out,name))
    for(const name of ['index.html','study.css','score.mjs','watch.mjs'])
      copyFileSync(new URL(name,import.meta.url),join(out,name))
  }finally{rmSync(work,{recursive:true})}
}
if(import.meta.main)await publish(process.argv[2])
