// Seed files for check-diff.c: one directory of paintings, region books,
// requests, takes, gallery marks and backups. Run from the repository root.
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {fixtures} from '../portable-check.mjs'
import {openEdition} from '../request.mjs'
import {compilePerformance,compileTake,saveTakeMark} from '../take.mjs'
import {galleryBackup,readGalleryBackup} from '../gallery-backup.mjs'
import {painting} from '../panorama/painting.mjs'
import {openRegions,packRegions} from '../panorama/regions.mjs'
import {packMedia} from '../media/index.mjs'

const out=process.argv[2]
const work=mkdtempSync(join(tmpdir(),'pp-diff-corpus-'))
const save=(name,data)=>writeFileSync(join(out,name),data)
try{
  fixtures(work)
  const names=['qfp1','qfp2','pn','lfd','lfb'],entries=[]
  for(const [i,name] of names.entries()){
    const source=readFileSync(join(work,name+'.pp'))
    save(name+'.media',source)
    for(const file of readdirSync(work))
      if(file.startsWith(name+'-')&&(file.endsWith('.pr')||file.endsWith('.resume')))
        copyFileSync(join(work,file),join(out,name+'.'+file.slice(name.length+1).replace(/\./g,'_')+'.request'))
    const scene=await openEdition(source,{life:readFileSync('experiments/living/lifeblood/life.wasm'),
      indexed:readFileSync('web/runtime-fast.wasm')})
    const clock=scene.info.clocks[0]
    const recording={channels:[clock],frames:[0,100].map(ms=>({ms,value:()=>ms?[2,5]:[0,1]}))}
    const views=compileTake(scene,[{us:0,request:{outputWidth:96,outputHeight:48}},
      {us:100000,request:{outputWidth:73,outputHeight:48,sample:288n}}])
    save(name+'.views.take',views)
    let take=views
    if(name==='lfd'||name==='lfb'){
      take=compilePerformance(scene,recording,{[clock]:clock},{outputWidth:96,outputHeight:48},
        name==='lfd'?'TD01':'TC01')
      save(name+'.signals.take',take)
    }
    save(name+'.tmark',await saveTakeMark(take,50000n))
    scene.close()
    entries.push({key:name,source,take,timeUs:i===0?(1n<<64n)-2n:BigInt(i)})
  }
  for(const [tag,rows,shared] of [['all',entries,false],
    ['shared',[entries[4],{...entries[4],key:'b',timeUs:9n},entries[2]],true]]){
    const blob=await galleryBackup(rows,undefined,{shared})
    save(tag+'.backup',new Uint8Array(await blob.arrayBuffer()))
    save(tag+'.gmark',(await readGalleryBackup(blob)).position)
  }
  const pn=painting()
  save('water.media',pn)
  save('water-gz.media',gzipSync(pn))
  save('water-pp.media',await packMedia(gzipSync(pn)))
  const book=await packRegions(pn)
  save('book.region',book)
  const local=bytes=>({length:bytes.length,read:(start,n)=>bytes.subarray(start,start+n)})
  const reader=await openRegions(local(book))
  const viewport={x:23920,y:18360,width:10240,height:5600}
  save('crop.region',await reader.archive([{...viewport,width:5600},{...viewport,x:29040,width:5120}]))
  const {media}=await reader.region({viewport,outputWidth:137,outputHeight:55},{},{portable:true})
  save('covered.media',media)
  execFileSync('python3',['-B','assurance/large/vectors.py','write',work])
  for(const file of readdirSync(work))
    if(file.endsWith('.lfb')||file.endsWith('.lfd'))
      if(readFileSync(join(work,file)).length<200000)
        copyFileSync(join(work,file),join(out,'large-'+file.replace('.','-')+'.media'))
}finally{rmSync(work,{recursive:true,force:true})}
