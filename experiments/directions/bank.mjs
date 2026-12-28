import {chanceHash} from './chance.mjs'
export const width=860,height=360
const count=width*height,words=4096,rows=256
const knots=[0,270,330,360,400,480,720,960,1035,1080,1130,1200]
const thresholds=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]
const byte=x=>Math.max(0,Math.min(255,Math.round(x)))
const wrap=(x,n)=>((x%n)+n)%n

export function weatherFor(day){
  return ['clear','clear','storm','flurry'][chanceHash('bay-weather',day)%4]
}
export function timeKeys(minute){
  if(!Number.isFinite(minute))throw Error('Invalid minute')
  const t=wrap(minute,1440)
  const i=knots.findLastIndex(k=>k<=t)
  return [i,(i+1)%12,Math.round(4096*(t-knots[i])/((knots[i+1]??1440)-knots[i]))]
}
// Classic range units are 1/280 step per second. Normalize to a 16-cell
// bank, retaining the actual period even for a five- or eight-colour source.
export function phaseAt(ms,rate,length=16){
  if(!Number.isSafeInteger(ms)||!Number.isInteger(rate)||rate<1||rate>65535||
     !Number.isInteger(length)||length<1||length>256)throw Error('Invalid range clock')
  const span=280000n*BigInt(length)
  const position=((BigInt(ms)*BigInt(rate))%span+span)%span
  // Only the final smooth colour interpolation coordinate is quantized.
  return Number(((position*65536n+span/2n)/span)%65536n)
}
export function seam(row){
  if(row.length!==16)throw Error('Expected sixteen colours')
  const jump=(a,b)=>Math.max(...[0,8,16].map(k=>Math.abs(((a>>>k)&255)-((b>>>k)&255))))
  const rest=row.slice(1).reduce((s,c,i)=>s+jump(row[i],c),0)/15
  const wrap=jump(row[15],row[0])
  return {wrap,mean:rest,suspect:wrap>Math.max(4,3*rest)}
}
export function decode(bytes){
  if(bytes.length!==4+count+36*212*3||String.fromCharCode(...bytes.slice(0,4))!=='PPD1')
    throw Error('Invalid keyed painting')
  const ink=bytes.subarray(4,4+count)
  if(ink.some(i=>i>=212))throw Error('Invalid ink')
  const keys=bytes.subarray(4+count)
  function palette(weather,k){
    const sky=['clear','storm','flurry'].indexOf(weather)
    if(sky<0)throw Error('Unknown weather')
    const result=new Uint32Array(words)
    for(let i=0;i<rows;i++){
      const source=i<190?i:190+(i-190)%22
      const at=((sky*12+k)*212+source)*3
      const [r,g,b]=keys.subarray(at,at+3)
      for(let j=0;j<16;j++){
        const a=j*Math.PI/8
        const rise=i<190?0:(.71*Math.sin(a)+.29*Math.sin(2*a+.41))*Math.min(17,3+g*.12)
        result[i*16+j]=0xff000000|byte(r+rise)|byte(g+rise)<<8|byte(b+rise*.83)<<16
      }
    }
    if(weather!=='clear'){
      // Inks 9–15 in the opening borrow the matching cloud band on either
      // side. This removes the solar silhouette without moving a pixel.
      for(let j=9;j<=15;j++){
        const y=84+(j-9)*8
        const flank=[322,325,328,387,390,393].map(x=>result[16*ink[y*width+x]])
        const rgb=[0,8,16].map(s=>byte(flank.reduce((v,c)=>v+(c>>>s&255),0)/flank.length))
        for(let i=0;i<190;i++)result[i*16+j]=0xff000000|rgb[0]|rgb[1]<<8|rgb[2]<<16
      }
    }
    return result
  }
  return {ink,palette}
}
export function addresses(ink,mode){
  if(!['round','ordered','weave'].includes(mode))throw Error('Unknown phase layout')
  const result=new Uint32Array(count)
  for(let i=0;i<count;i++){
    const x=i%width,y=Math.floor(i/width),base=ink[i]
    if(base<190){
      // A sparse set of slanting fall paths. Cell zero is always the
      // underlying paint, even when the other fifteen cells are wet.
      const column=x-Math.floor(y/5)
      const seed=Math.imul(column+819,1597334677)>>>0
      if((x-357.26)**2+(y-107.14)**2<25**2){
        result[i]=base*16+9+Math.max(0,Math.min(6,Math.round((y-84)/8)))
        continue
      }
      const position=(seed%8+Math.floor(y/2))%8
      result[i]=base*16+(seed%19===0?1+position:0)
      continue
    }
    const wave=mode==='weave'?(x+2*y)%3:0
    const travel=(x*(wave===1?-.039:.023)+y*(.63+wave*.18)+
      1.37*Math.sin(x*.021+y*.16)+.8*Math.sin(x*.039-y*.081))
    const threshold=mode==='ordered'?(thresholds[(y&3)*4+(x&3)]+.5)/16:.5
    result[i]=(base+22*wave)*16+(Math.floor(travel+threshold)&15)
  }
  return result
}
export async function player(wasm,bytes){
  const decoded=decode(bytes)
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors()
  const n=3*count+3*words+rows
  const base=e.memory.grow(Math.ceil(n/16384))*65536
  const heap=new Uint32Array(e.memory.buffer,base,n)
  let cursor=0
  function take(len){const v=heap.subarray(cursor,cursor+len);cursor+=len;return v}
  const pixels=take(count),offsets=take(count),keys=take(count)
  const ramp=take(words),a=take(words),b=take(words),phase=take(rows)
  for(let i=0;i<count;i++)offsets[i]=i
  let layout,previous
  function update(minute,ms,weather='clear',mode='ordered',clock='frame'){
    if(layout!==mode){keys.set(addresses(decoded.ink,mode));layout=mode}
    const [left,right,w]=timeKeys(minute)
    if(previous!==weather+left){
      a.set(decoded.palette(weather,left));b.set(decoded.palette(weather,right))
      previous=weather+left
    }
    for(let i=0;i<3;i++){
      const rate=[4914,2304,1842][i]
      const pos=clock==='tick'?Math.floor(ms*12/1000)*65536/Math.round(16*280*12/rate)
        :clock==='loop'?ms/32000*[35,16,13][i]*65536:phaseAt(ms,rate)
      phase.fill(Math.round(pos)&65535,190+i*22,212+i*22)
    }
    if(!e.bank(ramp.byteOffset,words,a.byteOffset,words,b.byteOffset,words,phase.byteOffset,rows,w))
      throw Error('Bank preparation failed')
    if(weather!=='clear'){
      const rain=weather==='storm'
      const head=1+wrap(Math.floor(clock==='loop'?ms*(rain?210:28)*8/32000:ms/(rain?19:145)),8)
      for(let ink=0;ink<190;ink++){
        const at=ink*16
        const base=ramp[at]
        const gleam=rain?24:57
        ramp[at+head]=0xff000000|byte((base&255)+gleam)|
          byte((base>>>8&255)+gleam)<<8|byte((base>>>16&255)+gleam)<<16
      }
    }
    return ramp
  }
  function draw(...args){
    update(...args)
    e.cycle(pixels.byteOffset,count,offsets.byteOffset,count,keys.byteOffset,count,ramp.byteOffset,words,0)
    return pixels
  }
  return {update,draw,keys,pixels}
}
