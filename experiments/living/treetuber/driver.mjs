// The only integration step. All durations in seconds. A paused tab cannot
// fling a branch across the picture or skip an entire fall in one update.
const clamp = (x, lo=0, hi=1) => Math.max(lo,Math.min(x,hi))
const signal = (x, fallback=0) => Number.isFinite(x) ? x : fallback
const identity = x => Number.isInteger(x) && x >= 0 && x <= 0xffffffff

export function initial() {
  return {
    time:0, voice:0, shimmer:0, glow:0, breath:0, wind:0,
    yaw:0, tilt:0, sway:0, mood:0, target:0, held:0, bloom:0,
    shock:0, drop:1, bird:0, landing:1
  }
}

export function advance(p, input={}, dt=0) {
  const d = clamp(signal(dt),0,.1)
  const time = p.time + d
  const follow = (value,goal,tau,rate) => {
    const delta = (goal-value) * -Math.expm1(-d/tau)
    return value + clamp(delta,-d*rate,d*rate)
  }
  const amplitude = clamp(signal(input.voice))
  const yaw = follow(p.yaw,clamp(signal(input.yaw),-1),.115,5)
  const target = clamp(signal(input.mood,p.target))
  // Hold has a Schmitt band: once a smile is engaged, small tracker wobble
  // does not reset its authored bloom sequence. A real release closes it.
  const smile = clamp(signal(input.smile))
  const held = smile >= .55 || (p.held > 0 && smile >= .35)
    ? Math.min(.25,p.held+d) : 0
  const hit = input.shock === true || input.shock === 1
  const trigger = hit && p.shock < 1
  // Shock is an event envelope, not a one-frame boolean. Keep the pulse in
  // numeric phase state so a recorded event can be resumed exactly.
  const shock = hit ? 1 : p.shock*Math.exp(-d/.72)
  const bird = identity(input.bird) ? input.bird : p.bird
  return {
    time,
    voice:follow(p.voice,amplitude,amplitude > p.voice ? .022 : .086,30),
    shimmer:(p.shimmer + .72*d*amplitude)%1,
    glow:follow(p.glow,amplitude,amplitude > p.glow ? .07 : .55,12),
    breath:.8*Math.sin(time*1.12 + .45*Math.sin(time*.49)) + .2*Math.sin(time*1.79),
    wind:time + .42*Math.sin(time*.77) + .18*Math.sin(time*.31),
    yaw, tilt:follow(p.tilt,clamp(signal(input.tilt),-1),.135,4),
    sway:follow(p.sway,yaw,.28,3),
    mood:follow(p.mood,target,.72,.125), target,
    held, bloom:clamp(p.bloom + (held >= .25 ? 1.1 : -.75)*d),
    shock, drop:trigger ? 0 : Math.min(1,p.drop+d/2.6),
    bird, landing:bird && bird !== p.bird ? 0 : Math.min(1,p.landing+d/1.45)
  }
}

// Deterministic visual seed, never an authentication token. Reserve 0 for no bird.
export function visitor(name) {
  let hash = 2166136261
  for (const ch of name) hash = Math.imul(hash ^ ch.codePointAt(0),16777619)
  return (hash >>> 0) || 1
}

export function demo(seconds) {
  const t = Math.max(0,signal(seconds)) % 72
  const {sin,cos,PI} = Math
  const phrase = clamp(.58 + .48*cos(t*1.44) + .32*sin(t*.71))
  return {
    voice:phrase*clamp(.5 + .31*sin(13*t) + .22*cos(22*t)),
    yaw:.56*sin(.56*t) + .2*sin(1.03*t),
    tilt:.38*sin(.83*t) - .21*cos(.49*t),
    mood:(1-cos(PI*t/36))/2,
    smile:t%10 < 3.8 ? 1 : 0,
    shock:t%12 >= 4 && t%12 < 4.3,
    bird:visitor(['Reed','Sedge','Brook','Alder','Ash','Iris'][Math.floor(t/12)])
  }
}

// Store the numeric state in ordered rows. Include filter history to support
// exact resumption. No mic samples, input events, names or wall-clock times.
const fields = Object.keys(initial())
const signed = new Set(['breath','yaw','tilt','sway'])
export function validate(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length !== fields.length) return false
  return fields.every(key => {
    const v = p[key]
    if (!Object.hasOwn(p,key) || !Number.isFinite(v)) return false
    if (key === 'bird') return identity(v)
    if (key === 'time' || key === 'wind') return v >= 0 && v <= Number.MAX_SAFE_INTEGER
    if (key === 'shock') return v >= 0 && v <= 1
    if (key === 'shimmer') return v >= 0 && v < 1
    if (key === 'held') return v >= 0 && v <= .25
    return v >= (signed.has(key) ? -1 : 0) && v <= 1
  })
}

function check(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 18000)
    throw Error('Expected 1–18,000 frames')
}
function verified(frames) {
  check(frames)
  for (let i=0;i<frames.length;i++) {
    if (!validate(frames[i]) || (i && frames[i].time < frames[i-1].time))
      throw Error('Invalid phase at frame '+i)
  }
  return frames
}
const layoutFields = ['scale','anchor','water','effects']
function validLayout(layout) {
  return layout && typeof layout === 'object' && !Array.isArray(layout) &&
    Object.keys(layout).length === layoutFields.length &&
    Number.isFinite(layout.scale) && layout.scale >= .25 && layout.scale <= 1 &&
    ['center','left','right','bottom'].includes(layout.anchor) &&
    typeof layout.water === 'boolean' && typeof layout.effects === 'boolean'
}
function checkLayouts(layouts,count) {
  if (!Array.isArray(layouts) || layouts.length !== count || !Array.from(layouts).every(validLayout))
    throw Error('Expected one valid layout per frame')
}
export function encode(frames, layout, layouts) {
  const data = {version:layout === undefined ? 1 : 2,fields,
    rows:verified(frames).map(p=>fields.map(k=>p[k]))}
  if (layouts !== undefined) {
    checkLayouts(layouts,frames.length)
    data.version=3
    data.layouts=layouts
  } else if (layout !== undefined) {
    if (!validLayout(layout)) throw Error('Invalid replay layout')
    data.layout = layout
  }
  return JSON.stringify(data)
}
export function decode(text) {
  if (typeof text !== 'string' || text.length > 10_000_000) throw Error('Expected a replay under 10 MB')
  const data = JSON.parse(text)
  if (![1,2,3].includes(data?.version) || JSON.stringify(data.fields) !== JSON.stringify(fields) ||
      (data.version === 2 && !validLayout(data.layout)))
    throw Error('Unknown TreeTuber replay')
  check(data.rows)
  const frames = verified(data.rows.map(row=>{
    if (!Array.isArray(row) || row.length !== fields.length) throw Error('Invalid phase row')
    return Object.fromEntries(fields.map((k,i)=>[k,row[i]]))
  }))
  if (data.version === 3) {
    checkLayouts(data.layouts,frames.length)
    Object.defineProperties(frames,{layouts:{value:data.layouts},layout:{value:data.layouts[0]}})
  }
  if (data.version === 2) Object.defineProperty(frames,'layout',{value:data.layout})
  return frames
}
