// Two independent ways to bring a boat into a project. Synthetic references
// let the recipient check every held pose against an existing work.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {run} from '../index.mjs'
import {lastReach} from '../last-reach.mjs'
import {living} from '../composition.mjs'
import {batchReaders,render} from '../painting.mjs'
import {readPlate} from '../plates/import.mjs'

// One binary selection, derived from the first still and its clean plate.
// Includes the oar and shadow. No offsets or later masks go into the fit.
export const boat={
  rect:[89,82,22,13],
  coverage:Buffer.from([
    '..........##..........',
    '.........####.........',
    '..........##..........',
    '..........###.........',
    '.........####.........',
    '.........####.........',
    '####.....####.........',
    '.#############.#######',
    '..###################.',
    '...#################..',
    '....###############...',
    '...###############.#..',
    '.....#####....######..'
  ].join('')).map(c=>c===35?255:0).toString('base64')
}
const checks=[
  {kind:'driver',target:'rower',clock:'boat'},
  {kind:'owner',pixel:[98,83],phases:{current:[0,1],boat:[0,1]},visible:'rower'}
]
const protect=[[0,0,224,80],[0,80,87,46],[115,80,109,46]]
const base=({project,revision,digest})=>({project,revision,digest})
const at=(i,j)=>({current:[i,12],boat:[j,8]})
const still=at(0,0)
const expected=living(lastReach())
const clean={...expected,layers:expected.layers.filter(l=>l.clock!=='boat')}
const view=async(scene,phases)=>(await render(scene,{phases})).data

async function accept(result) {
  const {project,proposal}=result
  assert.equal(result.status,'fit')
  assert.equal(result.evidence.verification.ok,true)
  const {review,playback}=await run('review',{project,proposal,verifyPlayback:true})
  assert.equal(playback.ok,true)
  assert.equal(review.verification.ok,true)
  return run('history',{...base(result),action:'accept',proposal,actor:'synthetic',reason:'Matches the reference pose by pose.'})
}

export async function compareSkiff(view,withCurrent) {
  const {source}=await run('export',{...view,format:'living'})
  const count=withCurrent?96:8
  const [before,after]=batchReaders([expected,source],count)
  for(let i=0;i<count;i++) {
    const phases=at(Math.floor(i/8),i%8)
    if(!Buffer.from(before.composite(phases)).equals(Buffer.from(after.composite(phases))))
      throw Error('Skiff mismatched at '+JSON.stringify(phases))
  }
  return count
}

export async function liftSkiff(project='lifted') {
  const png=await view(expected,still)
  const plate=await run('generate',{project,recipe:'plate',brief:'A still at the two weirs',
    plate:{id:'river',clocks:['current','boat'],png}})
  assert.equal(plate.report.error.changedPixels,0)
  const spec={...boat,id:'rower',clock:'boat',checks,protect,path:[
    [0,0],[1,0],[2,-1],[3,-1],[3,0],[2,0],[1,1],[0,1]
  ]}
  const args={...base(plate),recipe:'lift',brief:'Lift the boat. Keep the two banks and sky still.',lift:spec}
  const request=await run('generate',args)
  assert.equal(request.status,'needs-backing')
  assert.equal(request.report.selectedPixels,125)
  assert.equal((await run('history',{project})).proposals.length,0)
  const {rgb:mask}=await readPlate(request.image.data)
  const {width,height,rgb}=await readPlate(await view(clean,still))
  // Deliberately corrupt every pixel outside the advertised repair area.
  for(let i=0;i<rgb.length;i+=3) if(!mask[i]) rgb.set([255,0,255],i)
  const replacement=await sharp(rgb,{raw:{width,height,channels:3}}).png().toBuffer()
  const result=await run('generate',{...args,lift:{...spec,requestDigest:request.requestDigest,png:replacement.toString('base64')}})
  const count=await compareSkiff({project,proposal:result.proposal},false)
  const head=await accept(result)
  return {head,plate:plate.report,image:request.image,report:result.report,count}
}

export async function fitSkiff(project='observed') {
  const row=await run('open',{project,kind:'painting',source:clean})
  const observations=[]
  const observe=async phases=>observations.push({phases,png:await view(expected,phases)})
  for(let i=0;i<8;i++) await observe({current:[i,8],boat:[i,8]})
  const motion={id:'rower',slots:8,observations,selection:boat,protect,checks}
  const args={...base(row),recipe:'translation',brief:'Recover the skiff and its shadow from the supplied views.',motion}
  const first=await run('generate',args)
  assert.equal(first.status,'ambiguous')
  assert.deepEqual(first.next,{current:[1,8],boat:[0,8]})
  assert.equal((await run('history',{project})).proposals.length,0)
  await observe(first.next)
  const result=await run('generate',args)
  assert.equal(result.status,'fit',result.reason)
  assert.equal(result.operations.length,3)
  const count=await compareSkiff({project,proposal:result.proposal},true)
  const head=await accept(result)
  return {head,asked:first.next,observed:observations.length,heldOut:count-observations.length,
    layers:result.operations.map(({layer})=>layer.id),count}
}

// Twelve currents by eight skiff positions, then the still-plate lift
// and its binary request. The gallery can step them without a server.
export async function skiffSheet(mask) {
  const crop=[76,75,52,26], tiles=[]
  const [left,top,width,height]=crop
  for(let i=0;i<13;i++) {
    const project=i===12?'lifted':'observed'
    const moments=Array.from({length:8},(_,j)=>at(i%12,j))
    const {image}=await run('render',{project,mode:'sheet',crop,moments})
    tiles.push({input:Buffer.from(image.data,'base64'),left:0,top:i*height})
  }
  const input=await sharp(mask).extract({left,top,width,height}).png().toBuffer()
  tiles.push({input,left:0,top:13*height})
  return sharp({create:{width:width*8,height:height*14,channels:4,background:'#000'}})
    .composite(tiles).png().toBuffer()
}
