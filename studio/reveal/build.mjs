import {readFileSync,writeFileSync,mkdtempSync,openSync,closeSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {glasswater,drivers} from '../../experiments/living/crossing/glasswater.mjs'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {reveals} from '../../experiments/living/lifeblood/reveal.mjs'
import {owners} from '../../experiments/living/direction.mjs'
import {prepare,renderValidated} from '../../experiments/living/render.mjs'
import assert from 'node:assert/strict'
const [dest]=process.argv.slice(2)
const player=process.env.PLAYER
if(!dest||!player)throw Error('Set PLAYER, then node studio/reveal/build.mjs NEW.html')
const local=path=>readFileSync(new URL(path,import.meta.url))
const life=name=>local('../../experiments/living/lifeblood/'+name)
const scene=prepare(glasswater())
const temp=mkdtempSync(join(tmpdir(),'reveal-'))
try{
  const path=join(temp,'scene.json')
  writeFileSync(path,JSON.stringify({scene,drivers}))
  const fd=openSync(path,'r')
  let pack
  try{pack=execFileSync(player,['--compile','144'],{stdio:[fd,'pipe','pipe']})}
  finally{closeSync(fd)}
  writeFileSync(join(temp,'demo.qfp.gz'),pack)
  const wasm=life('life.wasm'),p=await openProgram(wasm,gunzipSync(pack))
  const names=scene.layers.map(l=>l.id)
  assert.equal(names.length,p.layers.length)
  const points=[[80,43],[80,71],[0,0],[159,95]]
  const checks=[]
  for(const [x,y] of points){
    const summary=reveals(p,x,y)
    for(const {ratios,visible,under} of summary.pairs){
      const args=[...ratios.flat()].map(String)
      const opts={env:{...process.env,PP_PACK_DIR:temp,PP_EVENT_LOG:''}}
      const bits=p.stackAtPhases(ratios,x,y)
      assert.equal(execFileSync(player,['--stack-phases','demo',String(x),String(y),...args],opts).readBigUInt64LE(),bits)
      const phases=Object.fromEntries(scene.clocks.map(({id},i)=>[id,ratios[i]]))
      assert.deepEqual(p.drawPhases(ratios),renderValidated(scene,phases))
      const expected=owners(scene,phases,x,y).map(({id})=>names.indexOf(id))
      assert.deepEqual(expected,names.map((_,i)=>i).filter(i=>bits&(1n<<BigInt(i))).reverse())
      assert.equal(visible,expected[0]??-1)
      assert.equal(under,expected[1]??-1)
    }
    checks.push({x,y,cells:summary.cells,queries:summary.queries,pairs:summary.pairs.length})
  }
  const bytes=[pack,wasm].map(f=>f.toString('base64'))
  const template=local('index.html').toString()
  const html=template.replace('/*READER*/',()=>life('program.mjs')+'\n'+life('reveal.mjs'))
    .replace('/*ASSETS*/',()=>JSON.stringify({bytes,names,drivers}))
  writeFileSync(dest,html,{flag:'wx'})
  console.log({checks,bytes:Buffer.byteLength(html)})
}finally{rmSync(temp,{recursive:true,force:true})}
