// Produce inputs on the authoring side. Consumer runs need no JS or checkout.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'
import {painting} from '../panorama/painting.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const life=read('../../experiments/living/lifeblood/life.wasm')
const indexed=read('../../web/runtime.wasm')
const write=(name,bytes)=>writeFileSync(join(process.argv[2],name),bytes)
const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
const plate=Buffer.concat([words(0x31504651,1720,720,384,0,0),
  Buffer.alloc(1720*720*4,words(0xff352ad7)),Buffer.alloc(384*4)])
for(const [id,input] of [
  ['lfb',read('../../experiments/living/lifeblood/programs/north-mole.qfp.gz')],
  ['lfd',gzipSync(readFileSync(join(process.argv[2],'sample.lfd')))],
  ['pn',gzipSync(painting())],
  ['qfp1',gzipSync(plate)],
  ['qfp2',read('../../experiments/longform/demo.qfp.gz')]
]){
  if(id==='lfb')write('escaped-title.bin',await packMedia(input,{title:'Lamp "A" \\ 波'}))
  const wire=await packMedia(input,id.startsWith('lf')?{clocks:['turn','swell']}:{},{indexedHint:id==='qfp2'})
  const edition=await openEdition(wire,{life,indexed})
  const view=await edition.createRenderer()
  const [a,b]=edition.info.clocks
  const camera=id==='pn'?{viewport:{x:23920,y:18360,width:10240,height:5600}}:{}
  const phases=a&&b?{[a]:[2,5],[b]:[1,2]}:{}
  write(id+'.pp',wire)
  for(const sample of [288n,2n**64n-1n]){
    const q={...camera,sample,phases,outputWidth:137,outputHeight:55}
    const name=id+'-'+sample
    const saved=edition.save(q)
    const {format,title,width,height,hz,clocks}=edition.info
    write(name+'.json',JSON.stringify({format,title,width,height,hz,clocks,
      request:edition.restore(saved),work:edition.preflight(q),events:view.events(q),
      nextChange:view.nextChange(q),nextVisualChange:view.nextChange(q,false)},
      (_,value)=>typeof value==='bigint'?String(value):value))
    write(name+'.bound',JSON.stringify(edition.preflightPlayback(q)))
    write(name+'.pr',saved)
    for(const outputBytes of [30140,30139,8000,4]){
      const fit=edition.fitPlayback(q,{outputBytes})
      write(name+'.fit-'+outputBytes,edition.save(fit.request))
    }
    if(id.startsWith('qfp')){
      for(const maxGridPixels of [7534,1]){
        const limited=await openEdition(wire,{indexed,limits:{maxGridPixels}})
        const fit=limited.fitPlayback(q,{outputBytes:30140})
        write(name+'.grid-'+maxGridPixels,limited.save(fit.request))
        const renderer=await limited.createRenderer()
        write(name+'.pixels-'+maxGridPixels,renderer.draw(fit.request))
        renderer.close()
        limited.close()
      }
    }
    if(id==='pn'){
      const {writes,edges}=edition.preflightPlayback(q)
      for(const [key,cap] of [['writes',writes-1],['edges',edges-1]]){
        const fit=edition.fitPlayback(q,{[key]:cap})
        write(name+'.'+key,String(cap))
        write(name+'.fit-'+key,edition.save(fit.request))
      }
    }
    write(name+'.rgba',view.draw(q))
    const events=view.events(q).map(n=>n+'\n').join('')
    write(name+'.events',events)
    const delay=includeEvents=>(view.nextChange(q,includeEvents)??sample)-sample
    write(name+'.schedule',delay(true)+' '+delay(false)+'\n'+events)
  }
  // Unconditional Wasm draws catch a native player sleeping past an edge.
  for(const step of [1n,97n]){
    const q={...camera,sample:287n,outputWidth:137,outputHeight:55,
      phases:step===97n&&b?{[b]:[1,2]}:{}}
    const prefix=id+'-'+step
    write(prefix+'.resume',edition.save(q))
    const frames=[],events=[]
    for(let i=0;i<12;i++,q.sample+=step){
      frames.push(Buffer.from(view.draw(q)))
      for(const name of view.events(q))events.push(q.sample+'\t'+name+'\n')
    }
    write(prefix+'.frames',Buffer.concat(frames))
    write(prefix+'.active',events.join(''))
  }
  view.close()
  edition.close()
}
