import {execFileSync} from 'node:child_process'

// Map opaque sRGB to a million integer units of linear-light Y. Quantise
// once per colour so opposite contributions cancel exactly in the sum.
const linear=Array.from({length:256},(_,i)=>{
  const x=i/255
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
})
function luminance(bytes,i){
  return Math.round(1e6*(.2126*linear[bytes[i]]+.7152*linear[bytes[i+1]]+.0722*linear[bytes[i+2]]))
}

// Feed consecutive transitions including wrap. A caller supplies two seconds
// of history before sample zero so sign changes and windows cross the seam.
export function meter(area,hz){
  if(!Number.isInteger(hz)||hz<2||hz>240||!Number.isInteger(area)||area<1||area>65536)
    throw Error('Invalid measurement dimensions')
  const last=new Int8Array(area),when=new Int32Array(area)
  const windows=new Int32Array(hz),aggregate=new Int32Array(hz)
  let sum=0,turns=0,prior=0,priorTick=0
  const maxima={}
  const record=(key,n,t)=>{
    if(t>=0&&(!maxima[key]||n>maxima[key].count))maxima[key]={count:n,tick:t}
  }
  function push(a,b,t){
    if(a.length!==area*4||b.length!==a.length)throw Error('Frame size mismatch')
    let up=0,down=0,flat=0,net=0,reversals=0
    if(a!==b)for(let i=0;i<area;i++){
      const p=4*i
      if(a[p+3]!==255||b[p+3]!==255)throw Error('Only opaque frames are supported')
      if(a[p]===b[p]&&a[p+1]===b[p+1]&&a[p+2]===b[p+2])continue
      const delta=luminance(b,p)-luminance(a,p)
      if(!delta){flat++;continue}
      const sign=Math.sign(delta)
      if(sign>0)up++
      else down++
      if(last[i]===-sign&&t-when[i]<=hz)reversals++
      last[i]=sign
      when[i]=t
      net+=delta
    }
    const sign=Math.sign(net)
    const reversed=sign!==0&&sign===-prior&&t-priorTick<=hz?1:0
    if(sign){prior=sign;priorTick=t}
    const slot=((t%hz)+hz)%hz
    sum+=reversals-windows[slot]
    turns+=reversed-aggregate[slot]
    windows[slot]=reversals
    aggregate[slot]=reversed
    record('changed',up+down+flat,t)
    record('brighter',up,t)
    record('darker',down,t)
    record('sameY',flat,t)
    record('reversingPixels',reversals,t)
    record('pixelReversalsPerSecond',sum,t)
    record('aggregateReversalsPerSecond',turns,t)
  }
  return {push,maxima}
}

export function ffmpeg(input,width,height,hz){
  if(!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||
    width*height>65536||!Number.isInteger(hz)||hz<2||hz>240)
    throw Error('Invalid FFmpeg measurement dimensions')
  const frameBytes=width*height*4
  if(!input.length||input.length%frameBytes)throw Error('Incomplete FFmpeg input')
  for(let i=3;i<input.length;i+=4)if(input[i]!==255)
    throw Error('Only opaque frames are supported')
  const args=['-nostdin','-loglevel','error','-f','rawvideo','-pixel_format','rgba',
    '-video_size',width+'x'+height,'-framerate',String(hz),'-i','pipe:0',
    '-vf','format=rgb24,photosensitivity=frames='+hz+':threshold=1:skip=1,'+
      'metadata=print:key=lavfi.photosensitivity.factor:file=-','-f','null','-']
  const output=execFileSync(process.env.FFMPEG||'ffmpeg',args,{input,encoding:'utf8',timeout:60000})
  const factors=Array.from(output.matchAll(/lavfi\.photosensitivity\.factor=([0-9.]+)/g),m=>Number(m[1]))
  if(factors.length!==input.length/frameBytes||factors.some(f=>!(f>=0&&f<=1)))
    throw Error('Unexpected FFmpeg factor metadata')
  let minFactor=1
  for(const factor of factors)if(factor<minFactor)minFactor=factor
  return {frames:factors.length,attenuated:factors.filter(f=>f<1).length,minFactor}
}
