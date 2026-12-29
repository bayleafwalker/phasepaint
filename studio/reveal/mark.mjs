// Cost belongs to one isolated mask change. Never charge unrelated edits to it.
import {isDeepStrictEqual} from 'node:util'
import {readFileSync,statSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {edit} from '../../experiments/living/edit.mjs'

export function stroke(source,id,points){
  const layer=source.scene.layers.find(l=>l.id===id)
  if(!layer?.coverage)throw Error('Choose a mask or masked pose')
  if(!points.length||points.length%2)throw Error('Supply local x y pairs')
  const [,,width,height]=layer.rect
  const indices=new Set()
  for(let i=0;i<points.length;i+=2){
    const x=points[i],y=points[i+1]
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=width||y>=height)
      throw Error('Point outside mask')
    indices.add(y*width+x)
  }
  const bytes=Buffer.from(layer.coverage,'base64')
  for(const i of indices)bytes[i]^=255
  return {...source,scene:edit(source.scene,id,{coverage:bytes.toString('base64')})}
}

export function isolateMark(a,b){
  const layer=a.scene.layers.findIndex((l,i)=>l.coverage&&l.coverage!==b.scene.layers[i]?.coverage)
  if(layer<0||!isDeepStrictEqual(a.drivers,b.drivers))return null
  const before=a.scene.layers[layer],after=b.scene.layers[layer]
  if(!after?.coverage)return null
  const layers=a.scene.layers.slice()
  layers[layer]={...before,coverage:after.coverage}
  if(!isDeepStrictEqual({...a.scene,layers},b.scene))return null
  const old=Buffer.from(before.coverage,'base64'),next=Buffer.from(after.coverage,'base64')
  let added=0,removed=0,first
  for(let i=0;i<old.length;i++){
    if(old[i]===next[i])continue
    first??=i
    if(old[i])removed++
    else added++
  }
  const [left,top,w]=before.rect,[dx,dy]=before.path?.[0]??[0,0]
  return {layer,id:before.id,added,removed,x:left+dx+first%w,y:top+dy+Math.floor(first/w)}
}

// Read only programs accepted by the Blood index. A changed endpoint retires
// the previous span and introduces a new one, even at zero net byte change.
export function markSpans(program,layer){
  const u=new Uint32Array(program.copyProgram().buffer)
  let at=8+3*u[4]+54*u[6]
  for(let i=0;i<layer;i++)at=u[at+3+u[at+2]]
  const poses=u[at+2]
  return Array.from({length:poses},(_,i)=>u.subarray(u[at+3+i],u[at+4+i]))
}
export function countSpans(old,next){
  let before=0,after=0,common=0
  for(let k=0;k<old.length;k++){
    const a=old[k],b=next[k]
    before+=a.length/2
    after+=b.length/2
    let i=0,j=0
    while(i<a.length&&j<b.length){
      const order=a[i]-b[j]||a[i+1]-b[j+1]
      if(order===0)common++
      if(order<=0)i+=2
      if(order>=0)j+=2
    }
  }
  return {before,after,retired:before-common,introduced:after-common,poses:old.length}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [from,to,id,...pairs]=process.argv.slice(2)
  if(!id||pairs.some(s=>!/^\d+$/.test(s)))throw Error('mark.mjs OLD.json NEW.json MASK X Y [X Y ...]')
  if(statSync(from).size>1048576)throw Error('Source exceeds 1 MiB')
  const changed=stroke(JSON.parse(readFileSync(from,'utf8')),id,pairs.map(Number))
  writeFileSync(to,JSON.stringify(changed),{flag:'wx'})
}
