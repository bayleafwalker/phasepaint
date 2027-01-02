// A movable window for scenes that are too large to preview whole.
import {bakePainting,bakeSamples,paintingBakeWork,MAX_BAKE_PIXELS} from './lifeblood/painting.mjs'
import {assemble,readLayers,viewPainter,wordsOf,LFB2} from './lifeblood/large.mjs'
import {phaseIndex} from './phases.mjs'
import {poseCount} from './drivers.mjs'

const COLUMNS=1280,ROWS=720,CLOSEST=1/16,WHOLE=4194304

export const needsWindow=(scene,limit=MAX_BAKE_PIXELS)=>scene.version===2&&
  (scene.width*scene.height>WHOLE||paintingBakeWork(scene)>limit)

/** Paint any part of a v2 scene: draw({x,y,w,h,columns,rows}, phases, solo) gives RGBA8. */
export function windowPainter(scene,cache){
  const samples=bakeSamples(scene)
  if(samples>MAX_BAKE_PIXELS)throw Error('This painting needs '+Math.ceil(samples/1e6)+
    ' million samples across its poses. The editor can preview '+MAX_BAKE_PIXELS/1e6+' million. Use fewer poses or smaller layers.')
  const baked=bakePainting(scene,cache)
  if(!baked)throw Error('This painting is too detailed to preview. Use fewer poses or simpler masks.')
  // Drawing reads only the layers, so the clock records stay empty.
  const head=[LFB2,scene.width,scene.height,1,scene.clocks.length,baked.length,0,0xff000000,...Array(3*scene.clocks.length).fill(0)]
  const words=wordsOf(assemble(head,baked.map(({ink,clock,ends,runs})=>
    ({ink,clock:clock<0?64:clock,poses:ends.map((end,i)=>runs.slice(2*(ends[i-1]??0),2*end))}))))
  const painter=viewPainter(words,readLayers(words))
  return ({x,y,w,h,columns,rows},phases,solo=null)=>{
    const {poses}=painter.select(scene.clocks.map(({id})=>phases[id]))
    return painter.render({x,y,width:w,height:h,w:columns,h:rows},
      {background:0,poses:solo===null?poses:poses.map((p,i)=>scene.layers[i].id===solo?p:null)})
  }
}

/** The layers that paint one pixel, topmost first, as direction.mjs owners() lists them. */
export function windowOwners(scene,draw,phases,x,y){
  return scene.layers.filter(l=>draw({x,y,w:1,h:1,columns:1,rows:1},phases,l.id)[3]).reverse().map(l=>{
    const count=poseCount(l)??scene.clocks.find(c=>c.id===l.clock)?.period
    return {id:l.id,color:l.color,clock:l.clock,pose:l.clock?phaseIndex(phases[l.clock],count):null,count}
  })
}

// Scale is painting pixels per screen pixel.
const wholeScale=({width,height})=>Math.max(width/COLUMNS,height/ROWS)
/** The window around a centre, kept inside the painting. */
export function place(scene,[cx,cy],scale){
  scale=Math.min(wholeScale(scene),Math.max(CLOSEST,scale))
  const fit=(size,screen)=>Math.min(size,Math.max(1,Math.round(screen*scale)))
  const w=fit(scene.width,COLUMNS),h=fit(scene.height,ROWS)
  const at=(c,part,size)=>Math.min(size-part,Math.max(0,Math.round(c-part/2)))
  const shown=n=>scale>1?Math.max(1,Math.round(n/scale)):n
  return {x:at(cx,w,scene.width),y:at(cy,h,scene.height),w,h,columns:shown(w),rows:shown(h),scale,
    whole:w===scene.width&&h===scene.height}
}
export const placeWhole=scene=>place(scene,[0,0],Infinity)
/** All of the painting, or the start of a strip that would be too thin to see. */
export const placeFirst=scene=>place(scene,[0,0],Math.max(1,Math.min(scene.width,scene.height)/180))
/** A rectangle with some room around it. A tiny one keeps its surroundings in sight. */
export const placeAround=(scene,[x,y,w,h])=>place(scene,[x+w/2,y+h/2],Math.max(1/4,1.25*Math.max(w/COLUMNS,h/ROWS)))
/** The painting pixel drawn at one pixel of the window. */
export const pixelAt=({x,y,w,h,columns,rows},column,row)=>
  [x+Math.floor((2*column+1)*w/(2*columns)),y+Math.floor((2*row+1)*h/(2*rows))]
