import sharp from 'sharp'
import {prepare,renderValidated} from '../../experiments/living/render.mjs'
import {checkWork,validate} from './painting.mjs'

const changed=0xffd73cff, unchanged=0x0d1d2cff
const clamp=(x,lo,hi) => Math.max(lo,Math.min(x,hi))

// Flood four-connected changes without recursion. Even on a checkerboard
// only the largest distinct windows survive, with raster order breaking ties.
function regionsFor(mask,width,height,maxCrops) {
  const regions=[]
  if (!maxCrops) return regions
  const queue=new Uint32Array(mask.length)
  let count
  function visit(i) {
    if (!mask[i]) return
    mask[i]=0
    queue[count++]=i
  }
  for (let start=0;start<mask.length;start++) {
    if (!mask[start]) continue
    count=0
    visit(start)
    let left=width,top=height,right=0,bottom=0
    for (let j=0;j<count;j++) {
      const i=queue[j], x=i%width, y=Math.floor(i/width)
      left=Math.min(left,x); top=Math.min(top,y)
      right=Math.max(right,x); bottom=Math.max(bottom,y)
      if (x) visit(i-1)
      if (x+1<width) visit(i+1)
      if (y) visit(i-width)
      if (y+1<height) visit(i+width)
    }
    if (regions.length===maxCrops && count<=regions.at(-1).changedPixels) continue

    // A hollow or winding component's centre can be unchanged. Keep a real
    // witness pixel even if the whole component cannot fit at native scale.
    const cx=(left+right)/2, cy=(top+bottom)/2
    let px,py,nearest=Infinity
    for (let j=0;j<count;j++) {
      const x=queue[j]%width, y=Math.floor(queue[j]/width)
      const distance=(x-cx)**2+(y-cy)**2
      if (distance<nearest) { nearest=distance; px=x; py=y }
    }
    const w=right-left+1,h=bottom-top+1
    const cw=Math.min(width,w+6,160), ch=Math.min(height,h+8,96)
    const x=clamp(w<=cw ? left-Math.floor((cw-w)/2) : px-Math.floor(cw/2),0,width-cw)
    const y=clamp(h<=ch ? top-Math.floor((ch-h)/2) : py-Math.floor(ch/2),0,height-ch)
    // Nearby changes already visible in a stronger crop need no extra row.
    const contains=({crop:[u,v,a,b]}) => u<=px && px<u+a && v<=py && py<v+b
    if (regions.some(r => r.changedPixels>=count && contains(r))) continue
    for (let i=regions.length-1;i>=0;i--) {
      const [u,v]=regions[i].pixel
      if (x<=u && u<x+cw && y<=v && v<y+ch && regions[i].changedPixels<count) regions.splice(i,1)
    }
    regions.push({crop:[x,y,cw,ch],bounds:[left,top,w,h],pixel:[px,py],changedPixels:count})
    regions.sort((a,b) => b.changedPixels-a.changedPixels)
    if (regions.length>maxCrops) regions.pop()
  }
  return regions
}

// Nearest-neighbour shrink can erase a one-pixel defect. A yellow overview
// pixel means at least one source pixel changed inside its footprint.
function poolDiff(raw,w,h,dw,dh) {
  const tile=Buffer.alloc(dw*dh*4)
  for (let i=0;i<dw*dh;i++) tile.writeUInt32BE(unchanged,4*i)
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    if (raw[(y*w+x)*4]===255) {
      const dest=Math.floor(y*dh/h)*dw+Math.floor(x*dw/w)
      tile.writeUInt32BE(changed,dest*4)
    }
  }
  return tile
}

async function sheet(frames,sourceWidth,sourceHeight,regions) {
  const gap=10, tile=208, row=96, overview=136, label=24
  const width=3*tile+4*gap
  const height=gap+label+overview+gap+regions.length*(label+row+gap)
  const panels=[], layers=[], captions=[]
  const text=(x,y,s) => captions.push('<text x="'+x+'" y="'+y+'">'+s+'</text>')
  const crops=[[0,0,sourceWidth,sourceHeight],...regions.map(r => r.crop)]
  for (const [i,crop] of crops.entries()) {
    const [left,top,w,h]=crop
    const y=i===0 ? gap : 2*gap+label+overview+(i-1)*(label+row+gap)
    const box=i===0 ? overview : row
    if (i) text(gap,y+15,'Crop '+i+' · x '+left+' · y '+top+' · '+w+' × '+h+' px')
    const fit=Math.min(tile/w,box/h)
    const scale=fit<1 ? fit : Math.floor(fit)
    const dw=Math.max(1,Math.round(w*scale)), dh=Math.max(1,Math.round(h*scale))
    for (const [column,[view,raw]] of Object.entries(frames).entries()) {
      const x=gap+column*(tile+gap)
      if (i===0) text(x,y+15,['Before','After','Changed pixels'][column])
      const rect=[x+Math.floor((tile-dw)/2),y+label+Math.floor((box-dh)/2),dw,dh]
      const input=view==='diff' && fit<1 ? poolDiff(raw,w,h,dw,dh)
        : await sharp(raw,{raw:{width:sourceWidth,height:sourceHeight,channels:4}})
        .extract({left,top,width:w,height:h})
        .resize(dw,dh,{fit:'fill',kernel:'nearest'}).raw().toBuffer()
      layers.push({input,raw:{width:dw,height:dh,channels:4},left:rect[0],top:rect[1]})
      panels.push({view,crop,rect})
    }
  }
  // Caption strings contain only fixed labels and numeric pixel coordinates.
  layers.push({input:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
    '"><g fill="#e1ecf2" font-family="sans-serif" font-size="13">'+captions.join('')+'</g></svg>')})
  const bytes=await sharp({create:{width,height,channels:4,background:'#182635'}})
    .composite(layers).png().toBuffer()
  return {image:{mimeType:'image/png',data:bytes.toString('base64'),width,height},panels}
}

// A review already covered the joint phase grid. Render its most changed
// cell once per revision. Only the overview can shrink below native scale.
export async function evidence(before,after,report,{maxCrops=3}={}) {
  if (!Number.isInteger(maxCrops) || maxCrops<0 || maxCrops>3)
    throw Error('Expected maxCrops in 0..3')
  validate(before)
  validate(after)
  const {width,height}=before
  if (width!==after.width || height!==after.height || report.comparisons.length!==1)
    throw Error('Expected a two-source comparison with matching dimensions')
  checkWork([before,after],1)
  const [comparison]=report.comparisons
  const phases=comparison.witness?.phases ?? comparison.firstMismatch ??
    Object.fromEntries(before.clocks.map(({id}) => [id,[0,1]]))
  const a=renderValidated(prepare(before),phases,report.target)
  const b=renderValidated(prepare(after),phases,report.target)
  const old=new Uint32Array(a.buffer), next=new Uint32Array(b.buffer)
  const mask=new Uint8Array(old.length)
  const diff=Buffer.alloc(a.length)
  let changedPixels=0
  for (let i=0;i<old.length;i++) {
    if (old[i]!==next[i]) { mask[i]=1; changedPixels++ }
    diff.writeUInt32BE(mask[i] ? changed : unchanged,4*i)
  }
  if (Boolean(changedPixels)!==Boolean(comparison.changedFrames) ||
      (comparison.witness && comparison.witness.changedPixels!==changedPixels))
    throw Error('Review witness disagrees with rendered comparison')
  const regions=changedPixels ? regionsFor(mask,width,height,maxCrops) : []
  const suggestions=regions.map(({pixel}) => ({tool:'inspect',phases,pixel}))
  if (report.target || !changedPixels) suggestions.push({tool:'render',mode:'ownership',phases})
  else suggestions.push({tool:'render',mode:'loop'})
  const result=await sheet({before:a,after:b,diff},width,height,regions)
  return {...result,phases,changedPixels,regions,suggestions}
}
