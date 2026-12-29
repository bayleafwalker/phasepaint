// Alternate rigs held out from the Evening Bell study. Use only inline artwork
// and the original North Mole plate. No imagery enters the learned model.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {beacon} from '../living/beacon.mjs'
import {frames,project,linked,encode,convert} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'

const repair=fileURLToPath(new URL('./repair.mjs',import.meta.url))
const player=process.env.PLAYER
if(!player)throw Error('Set PLAYER to the native Blood player')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const byId=(items,id)=>items.find(l=>l.id===id)
const rms=(pins,truth,hidden)=>Math.sqrt(hidden.reduce((sum,k)=>
  sum+(pins[k][0]-truth[k][0])**2+(pins[k][1]-truth[k][1])**2,0)/hidden.length)

// Original rotating measurement arm. A moving chassis carries an elbow, then
// a sliding gauge. Each quarter-turn changes both the hinge and local axes.
function gauge(){
  const rectangle=(id,joint,x,y,w,h)=>({id,joint,rect:[x,y,w,h],
    coverage:encode(new Uint8Array(w*h).fill(255))})
  const arm={id:'gauge',kind:'articulated',clock:'crank',color:'#ffe7a0',rect:[14,8,32,32],
    joints:[
      {id:'base',parent:null,pivot:[16,16],path:[0,1,2,2,1,0,-1,-2,-2,-1,0,0].map((x,i)=>[x,0,i>>2])},
      {id:'elbow',parent:'base',pivot:[22,16],path:[0,0,0,1,1,1,2,2,2,3,3,3].map(q=>[0,0,q])},
      {id:'tip',parent:'elbow',pivot:[26,16],path:[0,1,2,3,4,4,4,3,2,1,0,-1].map((x,i)=>[x,0,i%4])}
    ],parts:[rectangle('main','base',15,15,8,2),rectangle('link','elbow',22,16,9,1),
      rectangle('needle','tip',26,15,2,3)]}
  const link={source:'gauge',target:'reflection',mode:'reflection',color:'#637c98',dx:0,dy:48}
  return project({rig:1,links:[link],scene:{id:'gauge-test',version:2,width:64,height:96,
    clocks:[{id:'crank'}],events:[],layers:[
      {id:'sky',kind:'plate',rect:[0,0,64,96],color:'#192c47'},
      linked(arm,link),arm]}})
}
function measure(doc,id,pin,hidden){
  const folder=mkdtempSync(join(tmpdir(),'transfer-'))
  try{
    const original=prepare(doc.scene)
    const source=byId(original.layers,id), key=byId(source.joints,pin)
    const truth=key.path.map((_,i)=>frames(source,i).get(pin).pin)
    const obs=truth.map((p,i)=>hidden.includes(i)?null:p)
    const input=structuredClone(doc)
    const layer=byId(input.scene.layers,id)
    // Eliminate the source solution at every masked position. Keep authored
    // turns, which are controls and never part of the predicted channel.
    for(const i of hidden)byId(layer.joints,pin).path[i].fill(0,0,2)
    project(input,true)
    const projectPath=join(folder,'input.json'),trackPath=join(folder,'observed.json')
    writeFileSync(projectPath,JSON.stringify(input))
    writeFileSync(trackPath,JSON.stringify(obs))
    const out=join(folder,'repair')
    const report=JSON.parse(execFileSync(process.execPath,[repair,projectPath,id,pin,trackPath,out],
      {encoding:'utf8',timeout:120000}))
    const after=project(read(join(out,'repaired.rig.json')))
    const result=prepare(after.scene),fixed=byId(result.layers,id)
    assert.deepEqual(after.links,doc.links)
    assert.equal(report.nativeMatches,truth.length+1)
    const got=read(join(out,'points.json'))
    assert.deepEqual(report.inspect.map(p=>p.pose-1).sort((a,b)=>a-b),[...hidden].sort((a,b)=>a-b))
    let max=Infinity
    for(const entry of report.inspect){
      assert.ok(entry.spread>=0&&entry.spread<=max)
      assert.deepEqual(entry.proposals[report.method],got[entry.pose-1])
      max=entry.spread
    }
    let altered=0
    for(let i=0;i<truth.length;i++){
      assert.equal(byId(fixed.joints,pin).path[i][2],key.path[i][2])
      assert.deepEqual(frames(fixed,i).get(pin).pin,got[i])
      const phases=Object.fromEntries(original.clocks.map(c=>[c.id,[c.id===source.clock?i:0,truth.length]]))
      const a=renderValidated(original,phases),b=renderValidated(result,phases)
      if(!hidden.includes(i)){
        assert.deepEqual(got[i],truth[i])
        assert.deepEqual(b,a)
      }
      for(let j=0;j<a.length;j+=4)
        if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2])altered++
    }
    const error=rms(got,truth,hidden)
    assert.equal(error===0,altered===0)
    console.log(JSON.stringify({id,pin,hidden,method:report.method,rms:error,changedPixels:altered,
      native:report.nativeMatches,peakSpread:report.inspect[0].spread}))
  }finally{rmSync(folder,{recursive:true,force:true})}
}
const mole=beacon()
measure(project(mole),'signal','arm',[5,0])
convert(mole,byId(mole.layers,'beam'))
measure(project(mole),'beam','root',[9,0,1])
measure(gauge(),'gauge','tip',[11,0,1])
measure(gauge(),'gauge','tip',[3,4,5,6])
