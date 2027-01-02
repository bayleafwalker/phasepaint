import {openPaintingFile as openProgram,fitPicture} from '../../experiments/living/lifeblood/painting-file.mjs'

const limit = 32 * 1024 ** 2
// Older browsers, including Chrome 123, cannot iterate a ReadableStream directly.
async function* chunksOf(stream) {
  const reader = stream.getReader()
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) return
      yield value
    }
  } finally { await reader.cancel() }
}
export async function unpack(blob) {
  if (blob.size > limit + 65536) throw Error('Pack exceeds input budget')
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  let stream = blob.stream()
  if (magic[0] === 31 && magic[1] === 139) stream = stream.pipeThrough(new DecompressionStream('gzip'))
  const chunks = []
  let size = 0
  for await (const chunk of chunksOf(stream)) {
    size += chunk.length
    if (size > limit) throw Error('Decoded pack exceeds 32 MiB')
    chunks.push(chunk)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')
const decode = x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4
export const encode = x => x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055
const matrix = (rgb, rows) => rows.map(([r,g,b]) => r*rgb[0]+g*rgb[1]+b*rgb[2])
export const toP3 = rgb => matrix(rgb, [
  [.82246197,.17753803,0],[.0331942,.9668058,0],[.01708263,.07239744,.91051993]])
export const toSRGB = rgb => matrix(rgb, [
  [1.22494018,-.22494018,0],[-.04205695,1.04205695,0],[-.01963755,-.07863605,1.0982736]])
export const clamp = x => Math.max(0,Math.min(1,x))
export const swatch = rgb => '#'+hex(toSRGB(rgb).map(x => Math.round(255*encode(clamp(x)))))
export const pigment = color => toP3(color.slice(1).match(/../g).map(s => decode(parseInt(s,16)/255)))

// Validate first, then replace only ink words in a private copy. Blood still owns
// pose selection, borders, occlusion and clearing, even for equal source colours.
export async function open(wasm, source) {
  if (!(source instanceof Uint8Array) || source.length > limit) throw Error('Invalid pack')
  const data = new Uint8Array(source)
  await openProgram(wasm,data)
  const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))
  const words = new DataView(data.buffer)
  const read = i => words.getUint32(i*4,true)
  const slots = [7]
  let at = 8+3*read(4)+54*read(6)
  while (at < data.length/4) {
    slots.push(at)
    at = read(at+3+read(at+2))
  }
  const original = slots.map(i => Array.from(data.subarray(i*4,i*4+3)))
  const clocks = Array.from({length:read(4)},(_,i) => [0,1,2].map(j => BigInt(read(8+i*3+j))))
  const ids = data.slice()
  slots.forEach((s,i) => ids.set([i,0,0],s*4))
  const reader = await openProgram(wasm,ids)
  // Width and height are those of the picture. A huge canvas is shown shrunk.
  const {hz} = reader, full = {width:reader.width,height:reader.height}
  const {columns:width,rows:height} = fitPicture(full.width,full.height)
  const whole = width===full.width && height===full.height
  return {digest,width,height,full,hz,original,clocks,
    owners(t) {
      const frame = whole ? reader.draw(t) : reader.view({sample:t,columns:width,rows:height})
      const ids = new Uint8Array(width*height)
      for (let i=0;i<ids.length;i++) ids[i]=frame[4*i]
      return ids
    },
    source:()=>data.slice(),
    bake(palette) {
      if (palette.length !== slots.length) throw Error('Wrong palette length')
      const copy = data.slice()
      slots.forEach((s,i) => {
        const rgb = palette[i].bytes
        if (rgb.length !== 3 || !rgb.every(v => Number.isInteger(v) && v>=0 && v<=255))
          throw Error('Bad SDR entry '+i)
        copy.set(rgb,s*4)
      })
      return copy
    }
  }
}

const profile = 'light/1-linear-display-p3-d65-203'
export function project(pack) {
  return {profile, digest:pack.digest, minute:720, weather:'clear', strength:1, shimmer:0,
    sample:'0', exposure:0, shoulder:0,
    curves:[{name:'Sky',clear:[[720,[1,1,1]]],rain:[[720,[.48,.61,.8]]],fog:[[720,[.74,.8,.85]]],cloud:[[720,[.78,.84,.93]]],snow:[[720,[.83,.92,1.08]]]}],
    inks:pack.original.map((rgb,id) => ({
      id,name:id ? 'Layer '+id : 'Fill', base:toP3(rgb.map(v=>decode(v/255))),
      curve:0, delay:0, weather:'live', sky:1, wet:0, haze:0, emission:0, pin:false,
      day:'day', cycle:'shimmer', offset:0, gains:[1], sdr:1
    }))}
}

export function demo(pack,names) {
  const p = project(pack)
  const mole = pack.digest === '86d816b1b94b89de7712200b9b1899196495cdc6f1cb73bbca8d0b9259a04255'
  if (!mole && pack.digest !== 'c390bf721ac68af854d9d4fdfc8e3a4684a389ad343713791daf9377ebb920ab') return p
  p.minute = 1080
  p.shoulder = .21
  const clear = [[0,[.043,.08,.23]],[300,[.09,.19,.47]],[390,[1.34,.52,.33]],
    [555,[1.24,1.43,1.69]],[810,[1.15,1.55,2.1]],[1080,[1,1,1]],
    [1150,[.59,.23,.55]],[1260,[.064,.115,.34]]]
  const bank = tint => clear.map(([t,rgb]) => [t,rgb.map((c,i) => c*tint[i])])
  Object.assign(p.curves[0],{clear,rain:bank([.32,.54,.79]),fog:bank([.6,.72,.83]),cloud:bank([.77,.84,.91]),snow:bank([.83,.92,1.08])})
  if (mole) {
    // At night the disc reads as a moon. Retain the painted rim at every key.
    const disc=structuredClone(p.curves[0])
    disc.name='Disc and glints'
    for (const w of weathers) {
      const keys=disc[w]
      keys[0][1]=[.19,.43,1.8]
      keys[1][1]=[.21,.47,1.96]
      keys[7][1]=[.15,.36,1.5]
    }
    p.curves.push(disc)
  }
  p.inks.forEach((ink,i) => {
    ink.haze=mole ? (i<=12 ? .65 : i<=21 ? .28 : .06) : (i===1 ? .55 : .14)
    if (i) ink.name = names[i-1]
    if (mole && i===26) ink.delay = 91
    if (mole && (i===11 || i===12)) ink.curve=1
    if (mole ? [30,35,36].includes(i) : i===3) {
      Object.assign(ink,{sky:.1,emission:i===36 ? 3 : 1.6,gains:[1,[.8,.74,.66],.91,[1.12,1.14,1.2]],sdr:.77})
    }
    if (mole ? i>=15 && i<=21 : i===2) {
      Object.assign(ink,{curve:mole?1:0,sky:.77,wet:.2,emission:.03,gains:[1,[.8,.74,.66],.91,[1.12,1.14,1.2]],offset:mole ? (i-15)%4 : 0})
    }
  })
  return p
}

/** Gentle daylight for a painting nobody has lit: its own colours from morning to late afternoon. */
export function daylight(pack) {
  const p=project(pack)
  const clear=[[0,[.42,.5,.78]],[300,[.45,.53,.8]],[390,[1.06,.84,.74]],[540,[1,1,1]],
    [1000,[1,1,1]],[1110,[1.1,.8,.62]],[1210,[.6,.58,.82]],[1300,[.44,.52,.78]]]
  const bank=tint=>clear.map(([t,rgb])=>[t,rgb.map((c,i)=>c*tint[i])])
  Object.assign(p.curves[0],{clear,rain:bank([.62,.7,.84]),fog:bank([.78,.84,.9]),cloud:bank([.8,.85,.92]),snow:bank([.86,.93,1.05])})
  p.shoulder=.2
  for(const ink of p.inks){
    ink.haze=.2
    // Bright paint is usually a lamp, a window or the moon. Half its light stays on.
    if(ink.base[0]*.229+ink.base[1]*.692+ink.base[2]*.079>.5)Object.assign(ink,{sky:.5,emission:.5})
  }
  return p
}

export const weathers = ['clear','rain','fog','cloud','snow']
export function bindings(pack) {
  return ['day','shimmer',...pack.clocks.map((_,i) => 'clock-'+i)]
}
function check(ok,path) { if (!ok) throw Error('Invalid '+path) }
const range = (n,min,max) => Number.isFinite(n) && n>=min && n<=max
const int = (n,min,max) => Number.isInteger(n) && range(n,min,max)
const colour = a => Array.isArray(a) && a.length===3 && a.every(x=>range(x,-16,16))
const name = s => typeof s==='string' && s.trim() && s.length<=64
export function validate(pack,p) {
  check(p?.profile===profile,'lighting version or profile')
  check(p.digest===pack.digest,'pack digest — open the matching painting')
  check(typeof p.sample==='string' && /^(0|[1-9]\d{0,19})$/.test(p.sample) &&
    BigInt(p.sample)<=0xffffffffffffffffn,'sample')
  check(int(p.minute,0,1439) && int(p.shimmer,0,4095),'day or shimmer')
  check(weathers.includes(p.weather) && range(p.strength,0,1),'weather')
  check(range(p.exposure,-8,8) && range(p.shoulder,0,1),'SDR grade')
  check(Array.isArray(p.curves) && int(p.curves.length,1,65),'curves')
  let total=0
  for (const [i,c] of p.curves.entries()) {
    check(name(c?.name),'curve '+i)
    for (const w of weathers) {
      const keys = c[w]
      total+=keys?.length
      check(total<=16384,'key budget (16,384 across all curves)')
      check(Array.isArray(keys) && int(keys.length,1,1440) && keys.every((k,j) =>
        Array.isArray(k) && k.length===2 && int(k[0],0,1439) && (!j || k[0]>keys[j-1][0]) &&
        colour(k[1])), 'ordered keys for '+c.name+' / '+w)
    }
  }
  check(Array.isArray(p.inks) && p.inks.length===pack.original.length,'ink count')
  const axes = bindings(pack)
  p.inks.forEach((m,i)=>{
    const at = 'ink '+i+' '
    check(m?.follow===undefined || (int(m.follow,0,p.inks.length-1) &&
      m.follow!==i && p.inks[m.follow]?.follow===undefined),at+'reflection source')
    check(m?.id===i && name(m.name) && colour(m.base),at+'binding or pigment')
    check(int(m.curve,0,p.curves.length-1) && int(m.delay,-1439,1439) &&
      axes.includes(m.day) && axes.includes(m.cycle),at+'curve or clock')
    check(['live',...weathers].includes(m.weather) && typeof m.pin==='boolean' &&
      range(m.sky,0,1) && range(m.haze,0,1) && range(m.wet,-1,2) && range(m.emission,0,16) && range(m.sdr,0,8),at+'material')
    check(Array.isArray(m.gains) && int(m.gains.length,1,256) && m.gains.every(v=>range(v,0,16) ||
      (colour(v) && v.every(x=>x>=0)))
      && int(m.offset,0,m.gains.length-1),at+'cycle')
  })
  return p
}

// Keep the rational clock through knot and held-cell selection. Only the
// continuous blend weight goes to double. Moduli are at most u32.
export function lightAt(keys,[n,d],delay=0) {
  const period = 1440*d
  const t = (1440*n+(1440-delay)*d)%period
  let j = keys.findIndex(([minute])=>minute*d>t)
  if (j<0) j=0
  const [a,left] = keys[(j+keys.length-1)%keys.length]
  const [b,right] = keys[j]
  const fraction = ((t-a*d+period)%period)/(((b-a+1440)%1440 || 1440)*d)
  return left.map((v,i)=>v+(right[i]-v)*fraction)
}

// Linked light is resolved per ink, never per pixel. The water keeps its own
// pigment and output trim. Detaching copies the current source settings.
export function material(p,i) {
  const m=p.inks[i]
  return m.follow===undefined ? m : {...p.inks[m.follow],id:i,name:m.name,
    base:m.base,sdr:m.sdr,follow:m.follow}
}

export function resolve(pack,p) {
  validate(pack,p)
  const axes = {day:[p.minute,1440],shimmer:[p.shimmer,4096]}
  pack.clocks.forEach(([d,step,start],i) =>
    axes['clock-'+i]=[Number((BigInt(p.sample)*step+start)%d),Number(d)])
  return p.inks.map((_,i)=>{
    const m=material(p,i)
    const curve = p.curves[m.curve]
    const weather = m.weather==='live' ? p.weather : m.weather
    const weight = m.weather==='live' ? p.strength : 1
    const clear = lightAt(curve.clear,axes[m.day],m.delay)
    const sky = lightAt(curve[weather],axes[m.day],m.delay)
    const [n,d] = axes[m.cycle]
    const slot = (Math.floor(n*m.gains.length/d)+m.offset)%m.gains.length
    const gain = m.gains[slot]
    const wet = weather==='rain' ? 1+m.wet*weight : 1
    const haze = weather==='fog' ? m.haze*weight : 0
    const veil = sky[0]*.229+sky[1]*.692+sky[2]*.079
    const linear = m.base.map((v,i)=>{
      const light = clear[i]+(sky[i]-clear[i])*weight
      const lit = v*(light*m.sky*wet+m.emission)*(Array.isArray(gain)?gain[i]:gain)
      return m.pin ? v : lit*(1-haze)+veil*haze*[.56,.64,.73][i]
    })
    const grade = v => {
      if (m.pin) return v
      const x = v*2**p.exposure*m.sdr
      const knee = 1-p.shoulder
      return x<=knee || !p.shoulder ? x : knee+p.shoulder*(1-Math.exp((knee-x)/p.shoulder))
    }
    const sdr = toSRGB(linear).map(grade)
    const wide = linear.map(grade)
    const bytes = sdr.map(x=>Math.round(255*encode(clamp(x))))
    return {linear,slot,sdr,wide,bytes}
  })
}

export function restore(pack,json) {
  try {
    if (typeof json!=='string' || new TextEncoder().encode(json).length>8*1024**2) throw Error('Lighting file exceeds 8 MiB')
    const data=JSON.parse(json)
    // Legacy profiles have three banks. Preserve every existing key.
    if (Array.isArray(data?.curves) && data.curves.length<=65 && data.curves.every(c=>
      c && typeof c==='object' && !('snow' in c) && !('cloud' in c))) {
      for (const c of data.curves) {
        c.snow=structuredClone(c.clear)
        c.cloud=structuredClone(c.clear)
      }
    }
    const restored=validate(pack,data)
    // Reject data too deeply nested for a subsequent undo or save.
    JSON.stringify(restored)
    return {project:restored,warning:''}
  } catch (e) {
    return {project:project(pack),warning:e.message+' — original SDR loaded'}
  }
}

// Map room stores a bounded material header followed by one ordinary gzip LFB1.
// Only Blood interprets the span geometry and determines pixel ownership.
export async function openPainting(wasm,blob) {
  const magic = await blob.slice(0,4).text()
  if(magic!=='MPL1') return {pack:await open(wasm,await unpack(blob))}
  const prefix=await blob.slice(0,8).arrayBuffer()
  check(prefix.byteLength===8,'Map room header')
  const n=new DataView(prefix).getUint32(4,true)
  check(n>0 && n<=16384 && blob.size>n+40,'Map room size')
  const bytes=await blob.slice(8,8+n).arrayBuffer()
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  check(hex(new Uint8Array(digest))===hex(new Uint8Array(await blob.slice(8+n,40+n).arrayBuffer())),
    'Map room header checksum')
  const source=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  const pack=await open(wasm,await unpack(blob.slice(40+n)))
  check(source?.digest===pack.digest && typeof source.source==='string' &&
    /^[a-f0-9]{64}$/.test(source.source),'Map room geometry or source digest')
  check(['clear','rain','snow','cloud'].includes(source.weather),'Map room weather')
  check(JSON.stringify(source.clocks)===JSON.stringify(['cloud','motion','rain','snow','sway']) &&
    source.clocks.length===pack.clocks.length,'Map room clocks')
  const p=project(pack)
  check(Array.isArray(source.inks) && source.inks.length===p.inks.length,'Map room layer count')
  p.weather=source.weather
  const clear=[[0,[.11,.16,.34]],[300,[.22,.29,.51]],[390,[1.22,.64,.41]],
    [540,[1.04,.98,.91]],[720,[1,1,1]],[1000,[1.1,.98,.88]],
    [1110,[1.28,.6,.35]],[1210,[.31,.24,.46]]]
  const tint=rgb=>clear.map(([t,key])=>[t,key.map((x,i)=>x*rgb[i])])
  Object.assign(p.curves[0],{clear,cloud:tint([.77,.84,.91]),snow:tint([.83,.92,1.08]),
    rain:tint([.48,.61,.8]),fog:tint([.74,.8,.85])})
  const seen=new Set()
  source.inks.forEach((m,i)=>{
    check(name(m?.name) && !seen.has(m.name) && typeof m.pinned==='boolean' &&
      [m.depth,m.wet,m.light].every(x=>int(x,0,255)),'Map room ink '+i)
    if (m.name.startsWith('mirror-') || m.follow!==undefined) {
      check(int(m.follow,i+1,p.inks.length-1) &&
        /^mirror-(cap|(?:wet|front)-[0-9]+)$/.test(m.name) &&
        m.name==='mirror-'+source.inks[m.follow]?.name,'Map room reflection source')
      p.inks[i].follow=m.follow
    }
    seen.add(m.name)
    const base=i===0||m.name.startsWith('ink-')
    Object.assign(p.inks[i],{name:m.name,pin:m.pinned,
      delay:base?Math.round((255-m.light)*60/255):0,
      haze:(255-m.depth)/510,wet:.2*m.wet/255})
  })
  return {pack,materials:validate(pack,p),source}
}
