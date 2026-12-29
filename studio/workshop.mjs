// Rebuild the original workshop without downloading any footage or model.
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,renameSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {advance,initial,demo,encode} from '../experiments/living/treetuber/driver.mjs'
import {adapt,performanceSource} from '../experiments/living/performance.mjs'
import {timeline,serializeShot} from './spatial/shots.mjs'
import {replay} from '../experiments/living/replay.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const run=(bin,...args)=>execFileSync(bin,args,{cwd:root,stdio:['ignore','inherit','inherit']})
const node=(...args)=>run(process.execPath,...args)
const python=(...args)=>run(process.env.PY||'python3',...args)
const build='experiments/applications/collection/deliver.mjs'
const archive='experiments/applications/collection/archive.mjs'
const camera='studio/spatial/camera.py'
if(!process.env.PLAYER||process.argv.length!==3)throw Error('Use PLAYER=... node studio/workshop.mjs NEW_FOLDER')
const dest=resolve(process.argv[2])
if(existsSync(dest))throw Error('Choose a new workshop directory')
const stage=mkdtempSync(dest+'.building-')
const path=(...names)=>join(stage,...names)
try{
  node('studio/reveal/build.mjs',path('glasswater.html'))
  node('studio/reveal/editions.mjs',path('revisions.html'))
  node('studio/maps/inlet.mjs',path('inlet'))
  python('blood-native/transport/costs.py',path('inlet','demo.qfp.gz'),'--recovery',path('inlet','inlet.zip'),'--html',path('delivery.html'))
  node('studio/maps/check.mjs',path('inlet'),'144')
  node('experiments/predict/repair.mjs','--dusk','willow','bough','--arc',path('bough'))
  node('experiments/predict/repair.mjs','--dusk','willow','lamp','--slip',path('bell'))
  node(build,'build',path('edition'),'144','experiments/living/paintings.living',path('bell','scene.json'))
  const id='last-ferry'
  const source=path('edition','source',id+'.json')
  const {scene}=JSON.parse(readFileSync(source))
  let p=initial()
  const signals=[p]
  for(let i=1;i<=360;i++){
    p=advance(p,demo(i/60),1/60)
    signals.push(p)
  }
  const input=encode(signals)
  writeFileSync(path('willow.json'),input)
  const take=await adapt(performanceSource(input),scene,['shimmer',null,'sway'])
  const file=path(id+'.take.json')
  writeFileSync(file,JSON.stringify(take))
  const report=await replay(source,path('edition','packs',id+'.qfp.gz'),file,[3000,70,43])
  writeFileSync(path('trace.json'),JSON.stringify(report,null,2)+'\n')
  const reel='experiments/signals/reel.py'
  python(reel,'blood',path('edition','packs',id+'.qfp.gz'),path('loop.html'),
    '--player',process.env.PLAYER,'--frames','96','--stride','12','--penalty','240',
    '--marks','studio/ferry-marks.json')
  python(reel,'review',path('loop.html'),path('loop-review.json'))
  python(reel,'native',path('loop.html'),path('loop.qfp.gz'),'--player',process.env.PLAYER)
  const geometry=path('dusk','stage')
  python('studio/spatial/example.py',path('dusk'))
  python(camera,'fill',geometry,'--plate',path('dusk','rear.png'))
  python(camera,'check',geometry)
  python('studio/spatial/prefetch.py',geometry,path('prefetch.json'))
  python(camera,'live',geometry,path('camera'),'--weather','snow','--frames','12','--stride','4')
  const spec=JSON.parse(readFileSync(path('camera','camera.json')))
  const tour=timeline([
    {slot:0,t:0,x:75,y:53,zoom:1,ms:24000,curve:'ease',time:'run'},
    {slot:24,t:5,x:131,y:60,zoom:3,ms:12000,curve:'linear',time:'reverse'},
    {slot:12,t:3,x:77,y:55,zoom:2,ms:9000,curve:'ease',time:'toNext'}
  ],spec)
  writeFileSync(path('shot.json'),await serializeShot(tour,18000,spec))
  node(archive,'save',path('edition'),path('artist.ppa'),path('bell','repaired.rig.json'),file,
    '--maps',geometry,'--camera',path('camera'),'--shot',path('shot.json'))
  node(archive,'restore',path('artist.ppa'),path('restored'))
  node('studio/maps/check.mjs',path('restored','camera'),'13')
  if(process.env.CHROME){
    node('studio/spatial/check-live.cjs',path('restored','camera'))
    node('experiments/applications/collection/check-recovery.mjs',path('restored'))
    node('studio/spatial/check-shots.cjs',path('camera'))
  }
  renameSync(stage,dest)
  console.log('Workshop ready in',dest)
}finally{rmSync(stage,{recursive:true,force:true})}
