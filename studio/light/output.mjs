import {encode,clamp} from './light.mjs'

const modes = {
  srgb:['srgb','unorm8'],
  p3:['display-p3','float16'],
  hdr:['display-p3','float16']
}

// Probe on a fresh canvas before committing the visible one to a colour space.
export function surface(mode,make=()=>document.createElement('canvas')) {
  const [colorSpace,colorType] = modes[mode]
  const fp = colorType==='float16'
  try {
    const canvas = make()
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d',{colorSpace,colorType,
      toneMapping:{mode:mode==='hdr'?'extended':'standard'}})
    if (!ctx) throw Error('2D unavailable')
    const settings = ctx.getContextAttributes?.()
    const options = {colorSpace,pixelFormat:fp?'rgba-float16':'rgba-unorm8'}
    if (fp) {
      if (settings?.colorSpace!==colorSpace || settings?.colorType!==colorType)
        throw Error('P3 float16 unavailable')
      const patch = new Float16Array([mode==='hdr'?2:1,.125,.5,1])
      ctx.putImageData(new ImageData(patch,1,1,options),0,0)
      const out = ctx.getImageData(0,0,1,1,options)
      if (out.colorSpace!==colorSpace || !(out.data instanceof Float16Array) ||
          patch.some((v,i)=>out.data[i]!==v)) throw Error('P3 readback failed')
      if (mode==='hdr' && settings.toneMapping?.mode!=='extended')
        throw Error('Extended tone mapping unavailable')
    }
    const label = colorSpace+' · '+colorType+' · '+(settings?.toneMapping?.mode ?? 'tone mapping unknown')
    let frame
    return {canvas,mode,label,draw(width,height,owners,palette){
      if (canvas.width!==width || canvas.height!==height || !frame) {
        canvas.width=width
        canvas.height=height
        frame = fp ? new ImageData(new Float16Array(width*height*4),width,height,options)
          : ctx.createImageData(width,height)
      }
      const table = palette.map(c=>fp
        ? [...(mode==='hdr'?c.linear.map(x=>encode(Math.max(0,x))):c.wide.map(x=>encode(clamp(x)))),1]
        : [...c.bytes,255])
      const pixels=frame.data
      for (let i=0;i<owners.length;i++) {
        const c=table[owners[i]]
        pixels[4*i]=c[0]
        pixels[4*i+1]=c[1]
        pixels[4*i+2]=c[2]
        pixels[4*i+3]=c[3]
      }
      ctx.putImageData(frame,0,0)
    }}
  } catch (e) {
    if (!fp) throw e
    const fallback = surface('srgb',make)
    fallback.label = e.message+' — fallback to '+fallback.label
    return fallback
  }
}

// ST 2084 absolute luminance, with diffuse white at 203 cd/m².
export function pq(x) {
  const v = clamp(x*203/10000)**(2610/16384)
  return ((3424/4096+2413/128*v)/(1+2392/128*v))**(2523/32)
}
export function rec2020([r,g,b]) {
  // Retain precision around the blue zero crossing for saturated warm colours.
  return [.753833034361722*r+.198597369052616*g+.047569596585662*b,
    .045743848965358*r+.941777219811694*g+.012478931222948*b,
    -.001210340354518*r+.017601717301090*g+.983608623053428*b]
}

const u32 = n => new Uint8Array([n>>>24,n>>>16,n>>>8,n])
const crcTable = Uint32Array.from({length:256},(_,i)=>{
  for (let j=0;j<8;j++) i=(i>>>1)^((i&1)?0xedb88320:0)
  return i
})
function chunk(type,data) {
  const name = new TextEncoder().encode(type)
  let crc = -1
  for (const part of [name,data]) for (const byte of part) crc = crcTable[(crc^byte)&255]^(crc>>>8)
  return new Blob([u32(data.length),name,data,u32(~crc)])
}
export function compress(data,format='gzip') {
  return new Response(new Blob([data]).stream().pipeThrough(new CompressionStream(format))).arrayBuffer()
}

// Independent of canvas negotiation. Use full-range RGB, PNG 3 cICP and
// big-endian samples. A conventional sRGB chunk accompanies the byte path.
export async function png({width,height},owners,palette,mode) {
  const depth = mode==='srgb'?8:16
  const coding = {srgb:[1,13,0,1],p3:[12,13,0,1],hdr:[9,16,0,1]}[mode]
  if (!coding || owners.length!==width*height) throw Error('Invalid PNG output')
  const table = palette.map(c=>{
    if (depth===8) return c.bytes
    const rgb = mode==='hdr'?rec2020(c.linear).map(pq):c.wide.map(x=>encode(clamp(x)))
    return rgb.flatMap(x=>{const v=Math.round(65535*x); return [v>>>8,v&255]})
  })
  const stride = 1+width*depth*3/8
  const raw = new Uint8Array(stride*height)
  let at=0
  for (let i=0;i<owners.length;i++) {
    if (i%width===0) at++
    const rgb = table[owners[i]]
    raw.set(rgb,at)
    at+=rgb.length
  }
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),
    chunk('IHDR',new Uint8Array([...u32(width),...u32(height),depth,2,0,0,0])),
    chunk('cICP',new Uint8Array(coding)),
    ...(depth===8?[chunk('sRGB',new Uint8Array([0]))]:[]),
    chunk('IDAT',new Uint8Array(await compress(raw,'deflate'))),
    chunk('IEND',new Uint8Array())],{type:'image/png'})
}
