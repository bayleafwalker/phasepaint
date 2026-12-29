import {readCollection} from '../collection.mjs'
import {validate} from '../validate.mjs'
import {linked,project,contacts} from './model.mjs'

const byID=(items,id)=>items.find(item=>item.id===id)
const ordered=value=>value && typeof value==='object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value
const same=(a,b)=>JSON.stringify(a,(_,v)=>ordered(v))===JSON.stringify(b,(_,v)=>ordered(v))

export async function readArtwork(bytes,id) {
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(data?.v!==undefined || data?.collection!==undefined){
    const scenes=await readCollection(bytes)
    const scene=byID(scenes,id)??(scenes.length===1?scenes[0]:null)
    if(!scene)throw Error('Choose a collection containing '+id+' or a single scene')
    return scene
  }
  return data
}

// The revised painting supplies the scene, ink and masks. The open rig owns
// attachment choices and linked layers. Match by ID, never by array position.
export function revise(current,input,{motion=false,replace=false}={}){
  const before=project(structuredClone(current))
  if(input?.rig!==undefined)throw Error('Export the revised painting as a scene first')
  const scene=validate(structuredClone(input))
  if(scene.id!==before.scene.id)throw Error('Expected painting '+before.scene.id)
  const links=before.links
  const targets=new Set(links.map(l=>l.target))
  const notes=[]
  for(const old of before.scene.layers){
    if(old.kind!=='articulated'||targets.has(old.id))continue
    const next=byID(scene.layers,old.id)
    if(next?.kind!=='articulated')throw Error('Missing source rig '+old.id)
    const owner=id=>byID(next.joints,id)
    for(const j of old.joints){
      if(!owner(j.id))throw Error('Missing joint '+old.id+'/'+j.id)
    }
    if(!motion){
      if(old.joints.length!==next.joints.length)
        throw Error('New joints in '+old.id+'. Choose revised motion to include them.')
      next.joints=old.joints
      next.clock=old.clock
    }
    for(const part of old.parts){
      const updated=byID(next.parts,part.id)
      if(!updated)throw Error('Missing attachment '+old.id+'/'+part.id)
      if(updated.joint!==part.joint)notes.push(part.id+' kept on '+part.joint)
      updated.joint=part.joint
    }
    notes.push(old.id+' · '+next.parts.length+' parts · '+next.joints[0].path.length+' poses')
    for(const socket of contacts(next)){
      if(socket.bare.length)notes.push(socket.id+' lacks ink on '+socket.bare.join(', '))
      const slips=socket.gaps.filter(Boolean).length
      if(slips)notes.push(socket.id+' · '+slips+' loose poses')
    }
  }
  for(const link of links){
    const source=byID(scene.layers,link.source)
    const old=byID(before.scene.layers,link.target)
    const revised=byID(scene.layers,link.target)
    const copy=linked(source,link)
    if(revised){
      if(!same(revised,old)&&!same(revised,copy)){
        if(!replace)throw Error('Independent change to '+link.target+'. Review before replacing this copy.')
        notes.push(link.target+' incoming edits will be replaced')
      }
      scene.layers[scene.layers.indexOf(revised)]=copy
    }else{
      scene.layers.splice(scene.layers.indexOf(source),0,copy)
      notes.push(link.target+' restored behind '+source.id)
    }
    notes.push(link.target+' follows '+source.id+' · '+link.mode)
  }
  return {doc:project({rig:1,scene,links}),notes}
}
