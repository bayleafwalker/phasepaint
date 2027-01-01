// Author-facing inputs only. No evaluator, task answer or result label is imported.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import sharp from 'sharp'
import * as painting from '../painting.mjs'
import * as diagram from '../diagram.mjs'

export const settings=Object.freeze({
  model:'worker-fast',temperature:0,seed:409,max_tokens:4096,stream:false,
  chat_template_kwargs:{enable_thinking:false},response_format:{type:'json_object'}
})

export function sha(data) {
  return createHash('sha256').update(data).digest('hex')
}

function skill(kind) {
  const name=kind==='diagram'?'explain':'review'
  const text=readFileSync(new URL('./reference/'+name+'.md',import.meta.url),'utf8')
  const pinned={
    review:'5f515fc359992d16907bf24c7b640bc8f5eeb7d835d3722a1991af5986442347',
    explain:'848774e87109fcb97825bd21fe9334f78ff06e42a5e07056c797107340f9d0e2'
  }
  if(sha(text)!==pinned[name]) throw Error('Pilot skill changed')
  return {name,text}
}

function diagnostics(kind,source) {
  if(kind==='diagram') {
    const {cues,objects}=diagram.inspect(source)
    return {views:cues.map(({id,visible})=>({id,visible})),
      descriptions:objects.filter(o=>o.description).map(({id,description})=>({id,description}))}
  }
  const {layers,dependencies}=painting.inspect(source)
  return {dependencies,editable:layers.map(({id,editable})=>({id,editable}))}
}

// Three frames in one image, in the same order as the supplied coordinates.
async function preview(kind,source) {
  const drawing=kind==='diagram'
  const views=drawing?source.cues.map(({id})=>({cue:id})):
    [[0,0],[5,0],[0,5]].map(turns=>({
      phases:Object.fromEntries(source.clocks.map(({id},i)=>[id,[turns[i],8]]))
    }))
  const width=480, height=drawing?270:Math.round(width*source.height/source.width)
  const tiles=[]
  for(const view of views) {
    const {data}=await (drawing?diagram:painting).render(source,view)
    const input=await sharp(Buffer.from(data,'base64')).resize(width,height,
      {kernel:drawing?'lanczos3':'nearest'}).png().toBuffer()
    tiles.push({input,top:height*tiles.length,left:0})
  }
  const bytes=await sharp({create:{width,height:height*tiles.length,channels:3,background:'#ffffff'}})
    .composite(tiles).png().toBuffer()
  return {views,bytes}
}

export async function request(arm,sheet) {
  if(!['docs','skills','sdk','visual'].includes(arm)) throw Error('Unknown study arm')
  const {kind,source}=sheet
  const evidence={}
  const blocks=[kind==='diagram'?
    'Drawing v1. Items on the root appear in every cue. A connector refers to item IDs. One edit increments revision once.':
    'Living v2. Each animated layer selects its path pose from the clock named by its clock field. Every clock is an independent turn. Colours are #RRGGBB. Paint order follows layer order.']
  if(arm!=='docs') {
    const {name,text}=skill(kind)
    blocks.push('Reference skill with examples from other work:\n'+text)
    evidence.skill=name
  }
  if(arm==='sdk'||arm==='visual') {
    const inspection=JSON.stringify(diagnostics(kind,source))
    blocks.push('Studio inspection of your input:\n'+inspection)
    evidence.inspectionSha256=sha(inspection)
  }
  let image
  if(arm==='visual') {
    const {views,bytes}=await preview(kind,source)
    blocks.push('Input frames, top to bottom: '+JSON.stringify(views))
    image={type:'image_url',image_url:{url:'data:image/png;base64,'+bytes.toString('base64')}}
    evidence.previewSha256=sha(bytes)
    evidence.views=views
  }
  blocks.push('Brief and input:\n'+JSON.stringify(sheet),
    'Return the complete corrected source JSON object only. Preserve every field outside the brief. No envelope, explanation, comments, Markdown, code or abbreviated arrays.')
  const text=blocks.join('\n\n')
  const messages=[
    {role:'system',content:'You are editing one Phasepaint source. Reference material is context only. No tool calls. Return exactly one complete JSON source object.'},
    {role:'user',content:image?[{type:'text',text},image]:text}
  ]
  const body=JSON.stringify({...settings,messages})
  return {body,evidence:{...evidence,requestSha256:sha(body)}}
}
