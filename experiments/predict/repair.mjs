// Take numeric pins from the joint editor and return a linked, editable revision.
import {continueRepair} from './continue.mjs'
import {invoke} from './local-predict.mjs'
import {recommendPin,guidePage} from './pin-guide.mjs'
import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {deepStrictEqual} from 'node:assert'
import {bindPins} from '../living/rig/pin-review.mjs'
import {dusk} from '../living/rig/dusk.mjs'
import {frames,project,track,rotate} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'

const args=process.argv.slice(2)
const previous=args[0]==='--continue'?args[1]:null
if(args[0]==='--continue'&&(!previous||args.length!==4))
  throw Error('node repair.mjs --continue PREVIOUS_FOLDER OBSERVATIONS.json NEW_FOLDER')
const prior=previous?read(join(previous,'review.json')):null
const [input,layerId,jointId,observations,out,choice='auto']=previous?
  [join(previous,'repaired.rig.json'),prior.layer,prior.joint,args[2],args[3]]:args
if(!out)throw Error('node repair.mjs PROJECT LAYER JOINT POINTS NEW_FOLDER [auto|interpolate|hermite|harmonic|hold|linearGraph|compact|graph]')
function read(path){
  if(statSync(path).size>16*1024**2)throw Error('Expected file up to 16 MiB')
  return JSON.parse(readFileSync(path,'utf8'))
}
const demo=input==='--dusk'
const doc=demo?dusk():project(read(input))
const original=structuredClone(doc)
const layer=doc.scene.layers.find(l=>l.id===layerId)
const joint=layer?.joints?.find(j=>j.id===jointId)
if(!joint||doc.links.some(l=>l.target===layerId))
  throw Error('Choose a source rig and joint')
const n=joint.path.length,root=joint.parent===null
const pose=i=>frames(layer,i).get(jointId)
const arc=demo&&jointId==='bough'&&observations==='--arc'
const observed=demo?joint.path.map((_,i)=>(arc?i>=1&&i<=4:i===4)?null:pose(i).pin):read(observations)
const lineage=previous?await continueRepair(doc,prior,observed):{}
const complete=!!previous&&!observed.includes(null)
if(!Array.isArray(observed)||observed.length!==n||(!complete&&!observed.includes(null))||
   !observed.some(p=>p!==null))throw Error('Supply one pin per pose, including observations and gaps')
const path=observed.map((point,i)=>{
  if(point===null)return null
  if(!Array.isArray(point)||point.length!==2||!point.every(Number.isSafeInteger))
    throw Error('Expected integer canvas pin or null')
  const delta=pose(i).offset(point)
  if(delta.some(c=>Math.abs(c)>4096))throw Error('Offset outside rig bounds')
  return delta
})
const request={path,root}
if(demo){
  if(layerId!=='willow'||(!arc&&(jointId!=='lamp'||observations!=='--slip')))
    throw Error('Example: node repair.mjs --dusk willow lamp --slip NEW_FOLDER')
}
if(demo&&!arc){
  const bough=layer.joints[0].path.map(([x,y])=>[x,y])
  const tests=[]
  for(const length of [1,2,3,4])
    for(let i=0;i<n;i++)tests.push(bough.map((p,j)=>(j-i+n)%n<length?null:p))
  request.tests=tests
  request.testsRoot=true
}
const reply=complete?{candidates:{observed:path},recommended:'observed'}:JSON.parse(invoke(process.env.PY||'python3',[fileURLToPath(new URL('./repair.py',import.meta.url))],
  {input:JSON.stringify(request),timeout:120000,maxBuffer:16*1024**2}))
const method=choice==='auto'?reply.recommended:choice
if(!Object.hasOwn(reply.candidates,method))throw Error('Unknown prediction method')
function canvasPin([x,y],i){
  const p=pose(i),[u,v]=p.anchor
  const [dx,dy]=rotate(p.parentTurn,x,y)
  return [u+dx,v+dy]
}
const points=reply.candidates[method].map(canvasPin)
for(let i=0;i<n;i++)if(observed[i])deepStrictEqual(points[i],observed[i])
const report={...lineage,method,heldOutRMS:reply.heldOutRMS,heldWidth:reply.heldWidth,heldWindows:reply.heldWindows,filled:path.flatMap((p,i)=>p?[]:[i])}
// Sort uncertain positions before coincident proposals. Coordinates remain
// in the editor's canvas system even when a parent makes a quarter turn.
report.inspect=report.filled.map(i=>{
  const proposals=Object.fromEntries(Object.entries(reply.candidates).map(([name,path])=>
    [name,canvasPin(path[i],i)]))
  const pins=Object.values(proposals)
  const spread=Math.max(...pins.flatMap(([x,y])=>pins.map(([u,v])=>Math.hypot(x-u,y-v))))
  return {pose:i+1,spread,proposals}
}).sort((a,b)=>b.spread-a.spread||a.pose-b.pose)
if(demo&&!arc){
  const bough=layer.joints[0]
  report.boughRMS={}
  for(const key of Object.keys(reply.candidates)){
    report.boughRMS[key]=[1,2,3,4].map(length=>{
      let squared=0
      for(let i=0;i<n;i++){
        const predicted=reply.tests[(length-1)*n+i][key]
        for(let j=0;j<length;j++){
          const k=(i+j)%n,[x,y]=bough.path[k]
          squared+=(x-predicted[k][0])**2+(y-predicted[k][1])**2
        }
      }
      return Math.sqrt(squared/(n*length))
    })
  }
}
joint.path=track(layer,joint,points,1)
project(doc,true)
if(demo&&!arc)deepStrictEqual(joint.path[4],[0,0,0])
mkdirSync(out)
const save=(name,data)=>writeFileSync(join(out,name),JSON.stringify(data)+'\n',{flag:'wx'})
save('points.json',points)
save('repaired.rig.json',doc)
save('scene.json',doc.scene)
if(process.env.PLAYER){
  const player=process.env.PLAYER
  const run=(args,input='')=>invoke(player,args,{input,
    env:{...process.env,PP_PACK_DIR:out},timeout:30000,maxBuffer:34*1024**2})
  writeFileSync(join(out,'demo.qfp.gz'),run(['--compile','144'],JSON.stringify(doc.scene)),{flag:'wx'})
  prepare(doc.scene)
  for(let i=0;i<=n;i++){
    const pairs=doc.scene.clocks.map(c=>[c.id===layer.clock?i:0,n])
    const phases=Object.fromEntries(doc.scene.clocks.map((c,j)=>[c.id,pairs[j]]))
    const expected=Buffer.from(renderValidated(doc.scene,phases))
    const actual=run(['--draw-phases','demo',...pairs.flat().map(String)])
    if(!actual.equals(expected))throw Error('Native disagreement at pose '+i)
  }
  report.nativeMatches=n+1
}
if(complete){
  save('completed.json',{layer:layerId,joint:jointId,...lineage})
  report.nextPin={pose:null,reason:'all poses observed'}
}else{
  const review=await bindPins(original,doc,layerId,jointId,report)
  save('review.json',review)
  try{
    const {preview,...guide}=recommendPin(doc,review,{preview:true})
    save('pin-guide.json',{review:review.checksum,...guide})
    if(guide.rows.length)writeFileSync(join(out,'pin-guide.html'),guidePage(doc,review,observed,{...guide,preview}),{flag:'wx'})
    report.nextPin={pose:guide.pose,reason:guide.reason}
  }catch(error){
    // Optional comparison must not invalidate an otherwise usable revision.
    report.nextPin={pose:null,reason:error.message}
  }
}
console.log(JSON.stringify(report))
