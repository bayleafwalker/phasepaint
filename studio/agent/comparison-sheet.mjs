import sharp from 'sharp'
import {prepare} from '../../experiments/living/render.mjs'
import {checkWork, comparisonFrame, validate} from './painting.mjs'

// A shared camera is important when an alternative moves the target. Reuse
// the review's total extents, including clock combinations outside this sheet.
function framing(scenes, comparisons) {
  const {width,height}=scenes[0]
  if (!Array.isArray(comparisons) || comparisons.length!==scenes.length-1)
    throw Error('Expected one comparison per alternative')
  let left=width,top=height,right=0,bottom=0
  for (const [i,{candidate,bounds}] of comparisons.entries()) {
    if (candidate!==i+1) throw Error('Unexpected candidate order')
    if (bounds===null) continue
    if (!Array.isArray(bounds) || bounds.length!==4 || !bounds.every(Number.isSafeInteger))
      throw Error('Invalid comparison bounds')
    const [x,y,w,h]=bounds
    if (x<0 || y<0 || w<1 || h<1 || x+w>width || y+h>height)
      throw Error('Comparison bounds outside scene')
    left=Math.min(left,Math.max(0,x-1))
    top=Math.min(top,Math.max(0,y-1))
    right=Math.max(right,Math.min(width,x+w+1))
    bottom=Math.max(bottom,Math.min(height,y+h+1))
  }
  if (!right) throw Error('No changed bounds for the observations')
  return [left,top,right-left,bottom-top]
}

function check(scenes,report) {
  if (!Array.isArray(scenes) || scenes.length<2 || scenes.length>16)
    throw Error('Expected a baseline and 1–15 alternatives')
  const rows=report?.observations
  if (!Array.isArray(rows) || !rows.length || rows.length>16)
    throw Error('Expected 1–16 observations')
  const base=validate(scenes[0])
  const names=new Set(base.clocks.map(c=>c.id))
  for (const scene of scenes) {
    validate(scene)
    if (scene.width!==base.width || scene.height!==base.height || scene.clocks.length!==names.size ||
        scene.clocks.some(c=>!names.has(c.id))) throw Error('Expected matching dimensions and clock names')
  }
  if (report.target!=null && !scenes.some(s=>s.layers.some(l=>l.id===report.target)))
    throw Error('Unknown target layer')
  checkWork(scenes,rows.length)
  for (const {phases,groups} of rows) {
    if (!phases || typeof phases!=='object' || Array.isArray(phases) || Object.keys(phases).length!==names.size)
      throw Error('Expected one phase per clock')
    for (const id of names) {
      const pair=phases[id]
      if (!Object.hasOwn(phases,id) || !Array.isArray(pair) || pair.length!==2 ||
          !pair.every(Number.isSafeInteger) || pair[1]<=0) throw Error('Invalid phase for '+id)
    }
    if (!Array.isArray(groups) || !groups.length || groups.length>scenes.length)
      throw Error('Invalid observation groups')
  }
  return framing(scenes,report.comparisons)
}

// The labels contain only validated scene slugs, decimal integers and literals.
// Keep exact, unabridged vectors in panels. Prioritise the axes that actually
// vary when the number of clocks exceeds the space available in the gutter.
function clockLines(clocks,observations) {
  const ids=clocks.map(c=>c.id)
  const varies=id=>new Set(observations.map(o=>o.phases[id].join('/'))).size>1
  const shown=ids.length<=2 ? ids : ids.filter(varies).concat(ids.filter(id=>!varies(id))).slice(0,2)
  return observations.map(({phases})=>shown.map(id=>{
    const value=phases[id].join('/')
    const n=Math.max(3,15-value.length)
    const name=id.length>n ? id.slice(0,n-1)+'…' : id
    return name+' '+(value.length>12 ? '…' : value)
  }))
}

export async function comparisonSheet(scenes,report) {
  const crop=check(scenes,report)
  const [left,top,w,h]=crop
  const {observations:rows,target}=report
  const count=scenes.length, bands=Math.ceil(count/8), columns=Math.ceil(count/bands)
  const pitch=Math.min(224,Math.floor(896/columns))
  const width=180+pitch*columns
  const header=48, labels=36, inset=16
  const room=Math.floor((Math.floor(3_000_000/width)-header-inset-bands*labels)/(rows.length*bands))
  const rowHeight=Math.min(140,room,Math.max(66,Math.ceil(h*(pitch-8)/w)+8))
  const bandHeight=labels+rowHeight*rows.length
  const height=header+bands*bandHeight+inset
  const fit=Math.min((pitch-8)/w,(rowHeight-8)/h)
  const scale=fit<1 ? fit : Math.floor(fit)
  const dw=Math.max(1,Math.round(w*scale)), dh=Math.max(1,Math.round(h*scale))
  const panels=[], tiles=[], captions=[]
  const text=(x,y,label,size=13,color='#c1d5e0',weight=400,anchor='start')=>
    captions.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${label}</text>`)
  const title=target==null ? 'Composite' : target.length>17 ? target.slice(0,16)+'…' : target
  text(inset,30,title,18,'#f3fcff',700)
  text(width-inset,29,`${count} candidates   ·   ${rows.length} view${rows.length===1?'':'s'}   ·   crop ${w} × ${h} px`,13,'#b9d1da',400,'end')
  const lines=clockLines(scenes[0].clocks,rows)
  scenes.forEach(prepare)
  for (let band=0;band<bands;band++) {
    const y0=header+band*bandHeight
    captions.push(`<path d="M16 ${y0} H${width-inset}" stroke="#476273"/>`)
    const extra=Math.max(0,scenes[0].clocks.length-2)
    text(inset,y0+22,extra ? 'Phases  +'+extra+' more' : 'Phases',13,'#9cc1d0')
    for (let col=0;col<columns;col++) {
      const id=band*columns+col
      if (id<count) text(164+col*pitch+pitch/2,y0+22,id ? '#'+id : '#0  Base',14,id?'#e1edf4':'#ffd489',700,'middle')
    }
    for (const [row,{phases,groups}] of rows.entries()) {
      const y=y0+labels+row*rowHeight
      const line=y+rowHeight/2-17
      text(inset,line,`View ${row+1} · ${groups.length} groups`,13,'#84e0cf',700)
      for (const [j,label] of lines[row].entries()) text(inset,line+18*(j+1),label,12)
      for (let col=0;col<columns;col++) {
        const candidate=band*columns+col
        if (candidate>=count) break
        const scene=scenes[candidate]
        const rgba=comparisonFrame(scene,phases,target)
        const x=164+col*pitch+Math.floor((pitch-dw)/2), dy=y+Math.floor((rowHeight-dh)/2)
        const input=await sharp(rgba,{raw:{width:scene.width,height:scene.height,channels:4}})
          .extract({left,top,width:w,height:h}).resize(dw,dh,{fit:'fill',kernel:'nearest'}).raw().toBuffer()
        tiles.push({input,raw:{width:dw,height:dh,channels:4},left:x,top:dy})
        panels.push({candidate,row,phases,crop,rect:[x,dy,dw,dh]})
        captions.push(`<rect transform="translate(${x} ${dy})" width="${dw}" height="${dh}" fill="url(#matte)"/>`)
      }
    }
  }
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><pattern id="matte" width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#263e50"/><path d="M0 0h8v8H0zM8 8h8v8H8z" fill="#2b4559"/>
    </pattern></defs>
    <rect width="100%" height="100%" fill="#132535"/>
    <g font-family="sans-serif">${captions.join('')}</g></svg>`
  const bytes=await sharp(Buffer.from(svg)).composite(tiles).png().toBuffer()
  // Keep the API observation-major even when the image needs multiple bands.
  panels.sort((a,b)=>a.row-b.row || a.candidate-b.candidate)
  return {image:{mimeType:'image/png',data:bytes.toString('base64'),width,height},panels}
}
