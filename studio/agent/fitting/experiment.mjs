import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {render} from '../../../experiments/living/render.mjs'
import {fitTranslation} from './translation.mjs'

// A synthetic stencil over moving water. The clean plate must come from
// the same intervention. Even the pixels behind the lantern change.
export const background={
  version:2,id:'quay',width:32,height:20,clocks:[{id:'eddy'},{id:'signal'}],events:[],
  layers:[
    {id:'twilight',kind:'plate',rect:[0,0,32,20],color:'#19283b'},
    {id:'water',kind:'plate',rect:[0,6,32,14],color:'#285775'},
    {id:'current',kind:'ripple',rect:[0,6,32,14],color:'#539c9e',clock:'eddy',poses:8,seed:812}
  ]
}
export const lantern={
  id:'lantern',kind:'pose',rect:[11,5,5,6],color:'#ffd181',clock:'signal',
  coverage:Buffer.from(['00100','01110','11011','11111','11111','01110'].join(''),
    'ascii').map(c=>c===49?255:0).toString('base64'),
  path:[[0,0],[1,0],[3,1],[4,2],[4,2],[3,3],[1,2],[0,1]]
}
export const scene=layer=>({...background,layers:[...background.layers,layer]})
export const vector=(i,j)=>({eddy:[i,8],signal:[j,8]})
export const settings={id:'lantern',width:32,height:20,clocks:['eddy','signal'],slots:8}

function rgb(source,phases) {
  const rgba=render(source,phases)
  const out=Buffer.alloc(32*20*3)
  for(let i=0;i<32*20;i++) out.set(rgba.subarray(i*4,i*4+3),i*3)
  return out
}
export function capture(phases) {
  return {phases,rgb:rgb(scene(lantern),phases),background:rgb(background,phases)}
}

export function recover() {
  const aligned=Array.from({length:8},(_,i)=>capture(vector(i,i)))
  const ambiguous=fitTranslation({...settings,observations:aligned})
  const observations=[...aligned,capture(ambiguous.next)]
  const fit=fitTranslation({...settings,observations})
  return {aligned,ambiguous,observations,fit}
}

const key=({eddy,signal})=>eddy[0]*8+signal[0]
function footprint(image,plate) {
  const mask=Buffer.alloc(image.length/3)
  for(let i=0;i<image.length;i++) if(image[i]!==plate[i]) mask[Math.floor(i/3)]=1
  return mask
}

// Measure leakage on pairs of held-out cells only. Compare the predicted
// contribution over each matched plate so water motion cannot count as a leak.
export function score(layer,observations) {
  const training=new Set(observations.map(row=>key(row.phases)))
  const predictions=new Map()
  let seenErrors=0,heldErrors=0,leaks=0,pairs=0
  for(let i=0;i<8;i++) for(let j=0;j<8;j++) {
    const phases=vector(i,j)
    const actual=capture(phases)
    const predicted=rgb(scene(layer),phases)
    if(training.has(key(phases))) {
      if(!actual.rgb.equals(predicted)) seenErrors++
    } else {
      if(!actual.rgb.equals(predicted)) heldErrors++
      predictions.set(key(phases),footprint(predicted,actual.background))
    }
  }
  for(const [k,mask] of predictions) {
    const next=predictions.get((k+8)%64)
    if(!next) continue
    pairs++
    if(!mask.equals(next)) leaks++
  }
  return {seen:training.size,seenErrors,held:predictions.size,heldErrors,pairs,leaks}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {aligned,ambiguous,observations,fit}=recover()
  // Counterfactual only. The fitter actually abstained on the diagonal.
  const wrong={...fit.layer,clock:'eddy'}
  console.log(JSON.stringify({
    ambiguous,driver:fit.layer.clock,
    arbitraryChoice:score(wrong,aligned),
    afterIntervention:score(fit.layer,observations),
    wrongOnSameSplit:score(wrong,observations),
    layerBytes:Buffer.byteLength(JSON.stringify(fit.layer)),
    inputRGBBytes:observations.reduce((n,row)=>n+row.rgb.length+row.background.length,0)
  },null,2))
}
