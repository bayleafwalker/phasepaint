import {ffmpeg,meter} from './measure.mjs'

// Synthetic buffers only. No display output or saved animations.
export function controls(){
  const width=64,height=32,area=width*height,hz=144
  const dark=Buffer.alloc(area*4,Buffer.from([0,0,0,255]))
  const bright=Buffer.alloc(area*4,255)
  const striped=Buffer.from(dark),inverted=Buffer.from(bright)
  for(let i=0;i<area;i++)if((i>>2)%2){
    striped.fill(255,4*i,4*i+3)
    inverted.fill(0,4*i,4*i+3)
  }
  return Object.entries({still:[dark,dark],alternating:[dark,bright],stripes:[striped,inverted]}).map(([id,f])=>{
    const {push,maxima}=meter(area,hz)
    for(let i=-2*hz;i<hz;i++)push(f[(i+1)&1],f[i&1],i)
    return {id,maxima,ffmpeg:ffmpeg(Buffer.concat(Array(hz/2).fill(f).flat()),width,height,hz)}
  })
}
