// Bundle the fixed SDK module graph. No input from a painting enters source code.
import {readFileSync,writeFileSync} from 'node:fs'
import {openEdition} from './request.mjs'
import {posix} from 'node:path'

const read=name=>readFileSync(new URL(name,import.meta.url))
const life='../experiments/living/lifeblood/'
export async function offline(painting,view){
  const wasm=read(life+'life.wasm'),indexed=read('../web/runtime.wasm')
  if(view&&!painting)throw Error('A saved view requires its painting')
  if(painting){
    const scene=await openEdition(painting,{life:wasm,indexed})
    try{if(view)scene.restore(view)}
    finally{scene.close()}
  }
  const imports={}
  for(const name of ['request','probe','media/index','media/record','core','indexed','program','panorama/index']){
    const source=read((name==='program'?life:'')+name+'.mjs').toString()
      .replace(/'(\.\.?\/[^']+?)\.mjs'/g,(_,path)=>"'pp/"+posix.join(posix.dirname(name),path)+"'")
    imports['pp/'+name]='data:text/javascript;base64,'+Buffer.from(source).toString('base64')
  }
  const embedded={
    modules:JSON.stringify({imports}),life:wasm.toString('base64'),
    indexed:indexed.toString('base64'),
    painting:painting?Buffer.from(painting).toString('base64'):'',
    view:view?Buffer.from(view).toString('base64'):'',
    license:['../LICENSE','../BLOOD-LICENSE.txt'].map(n=>read(n).toString()
      .replaceAll('&','&amp;').replaceAll('<','&lt;')).join('\n')
  }
  return read('offline.html').toString().replace(/@@(\w+)@@/g,(_,key)=>embedded[key])
}
if(import.meta.main){
  const [out,painting,view]=process.argv.slice(2)
  if(!out||process.argv.length>5)throw Error('Usage: node sdk/offline.mjs reader.html [painting.pp [view.pr]]')
  writeFileSync(out,await offline(painting&&readFileSync(painting),view&&readFileSync(view)))
}
