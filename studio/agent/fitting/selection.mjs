import {decodeCoverage} from '../../../experiments/living/masks.mjs'

const ink=(rgb,i)=>(rgb[3*i]<<16)|(rgb[3*i+1]<<8)|rgb[3*i+2]
const decline=reason=>({status:'unsupported',reason})

// An explicit silhouette in the first image supplies the otherwise
// unknowable ownership of pixels matching the paint behind them.
export function trackSelection({width,height,selection,observations}) {
  const {rect,coverage}=selection
  if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isSafeInteger)||
     Object.keys(selection).some(k=>!['rect','coverage'].includes(k)))
    throw Error('Expected a first-frame rect and optional coverage')
  const [x,y,w,h]=rect
  if(x<0||y<0||w<1||h<1||x+w>width||y+h>height||width*height>262144)
    throw Error('Selection must fit a canvas of at most 262144 pixels')
  const mask=coverage===undefined?null:decodeCoverage(coverage,w,h)
  const marks=[],byInk=new Map()
  for(let j=0;j<w*h;j++) {
    if(mask&&!mask[j]) continue
    const u=x+j%w,v=y+Math.floor(j/w),color=ink(observations[0].rgb,v*width+u)
    const mark={u,v,color}
    marks.push(mark)
    if(!byInk.has(color)) byInk.set(color,[])
    byInk.get(color).push(mark)
  }
  const measured=[]
  let visits=0
  for(const {phases,rgb,background} of observations) {
    let anchor,options,changed=0
    // Every visible difference has to come from a mark of that ink.
    // Use the rarest as an anchor. This enumerates every possible match.
    for(let i=0;i<width*height;i++) {
      const color=ink(rgb,i)
      if(color===ink(background,i)) continue
      changed++
      const choices=byInk.get(color)
      if(!choices) return decline('unexpected-ink')
      if(!options||choices.length<options.length) {
        anchor=i
        options=choices
      }
    }
    if(!changed) return decline('no-visible-ink')
    let position
    for(const choice of options) {
      if(++visits>16_000_000) throw Error('Selection matching exceeds 16 million visits')
      const dx=anchor%width-choice.u,dy=Math.floor(anchor/width)-choice.v
      if(!measured.length&&(dx||dy)) continue
      if(x+dx<0||y+dy<0||x+w+dx>width||y+h+dy>height) continue
      let matches=true,count=0
      for(const {u,v,color} of marks) {
        if(++visits>16_000_000) throw Error('Selection matching exceeds 16 million visits')
        const i=(v+dy)*width+u+dx
        if(ink(rgb,i)!==color) { matches=false;break }
        if(ink(background,i)!==color) count++
      }
      // Since every mark agrees with the frame, equality of counts also
      // proves that no change occurred outside the translated silhouette.
      if(!matches||changed!==count) continue
      if(position) return decline('ambiguous-position')
      position=[dx,dy]
    }
    if(!position) return decline('no-exact-position')
    measured.push({phases,position})
  }
  return {measured}
}
