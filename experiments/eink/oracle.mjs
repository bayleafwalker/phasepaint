// The test oracle. It renders through the checked-in Lifeblood Wasm reader, maps
// inks and collects rectangles by itself and finds the next change by comparing
// pictures. It shares no code with the Blood core and schedules nothing real.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../living/lifeblood/program.mjs'

const DAY = 86400
const wasm = readFileSync(new URL('../living/lifeblood/life.wasm', import.meta.url))
const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]
const luma = ([r,g,b]) => Math.floor((299*r+587*g+114*b+500)/1000)
const rgbOf = word => [word&255, (word>>>8)&255, (word>>>16)&255]

const gcd = (a,b) => b ? gcd(b,a%b) : a

// clocks is the text the Blood CLI takes: h0 held sample, s5760 stretch, l live.
export async function open(path, panel, clockText) {
  const decoded = gunzipSync(readFileSync(path))
  const program = await openProgram(wasm, decoded)
  const words = new Uint32Array(decoded.buffer.slice(decoded.byteOffset, decoded.byteOffset+decoded.length))
  const info = program.schedule.map(([modulus,step,offset]) => ({modulus, step, offset, turn: modulus/gcd(modulus,step)}))
  const clocks = clockText.split(',').map(c => c[0] === 'l' ? {live:true} : c[0] === 'h' ? {hold:+c.slice(1)} : {stretch:+c.slice(1)})
  const {width:W, height:H} = panel
  const scale = Math.min(Math.floor(W/program.width), Math.floor(H/program.height))
  const left = (W-scale*program.width)>>1, top = (H-scale*program.height)>>1
  const colours = panel.inks.map(h => [0,2,4].map(i => parseInt(h.slice(i,i+2),16)))

  // Every ink in the file, for the grey range. The first is the ground.
  const inks = [words[7]]
  let at = 8+3*words[4]+54*words[6]
  for (let i = 0; i < words[5]; i++) { inks.push(words[at]); at = words[at+3+words[at+2]] }
  const lumas = inks.map(w => luma(rgbOf(w))), lo = Math.min(...lumas), hi = Math.max(...lumas)

  const tiles = new Map()
  function tile(word) {
    let t = tiles.get(word)
    if (t) return t
    let c = rgbOf(word)
    if (panel.gray) { const y = hi > lo ? Math.floor((luma(c)-lo)*255/(hi-lo)) : luma(c); c = [y,y,y] }
    let best = Infinity, a = 0, b = 0, mix = 0
    for (let i = 0; i < colours.length; i++) for (let j = i; j < colours.length; j++) for (let m = 0; m <= 16; m++) {
      let err = 0, far = 0
      for (let n = 0; n < 3; n++) {
        const w = [3,6,1][n]
        err += w*(16*c[n]-(colours[i][n]*(16-m)+colours[j][n]*m))**2
        far += w*(colours[i][n]-colours[j][n])**2
      }
      err += Math.floor(m*(16-m)*far/8)
      if (err < best) [best,a,b,mix] = [err,i,j,m]
    }
    t = bayer.map(v => v < mix ? b : a)
    tiles.set(word, t)
    return t
  }

  const sampleAt = (i, g) => {
    const c = clocks[i]
    if ('hold' in c) return BigInt(c.hold)
    if ('live' in c) return BigInt(g)*BigInt(program.hz)
    return BigInt(g)*BigInt(info[i].turn)/BigInt(c.stretch)
  }
  const phases = g => info.map(({modulus,step,offset}, i) =>
    [Number((sampleAt(i,g)%BigInt(modulus)*BigInt(step)+BigInt(offset))%BigInt(modulus)), modulus])
  const posesFor = turns => program.layers.map(({clock,poses}) =>
    clock === null ? 0 : Math.floor(turns[clock][0]*poses/turns[clock][1]))

  const cache = new Map()
  // The independent full render: reference pixels, then the panel mapping.
  function render(g) {
    const turns = phases(g), key = posesFor(turns).join()
    let image = cache.get(key)
    if (image) return image
    const rgba = program.drawPhases(turns)
    const source = new Uint32Array(rgba.buffer, rgba.byteOffset, program.width*program.height)
    const ground = tile(words[7])
    image = new Uint8Array(W*H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = Math.floor((x-left)/scale), v = Math.floor((y-top)/scale)
      const t = u >= 0 && u < program.width && v >= 0 && v < program.height ? tile(source[v*program.width+u]) : ground
      image[y*W+x] = t[(y&3)*4+(x&3)]
    }
    if (cache.size > 128) cache.delete(cache.keys().next().value)
    cache.set(key, image)
    return image
  }

  function rectangles(before, after) {
    const list = [], {xalign, yalign, maxRects} = panel
    const join = (a,b) => {
      const x = Math.min(a.x,b.x), y = Math.min(a.y,b.y)
      return {x, y, w: Math.max(a.x+a.w,b.x+b.w)-x, h: Math.max(a.y+a.h,b.y+b.h)-y}
    }
    const area = r => r.w*r.h
    function add(x0, x1, y) {
      const s = {x:x0, y, w:x1-x0, h:1}
      const i = list.findIndex(r => r.y+r.h >= y && x0 <= r.x+r.w && x1 >= r.x)
      if (i >= 0) { list[i] = join(list[i], s); return }
      list.push(s)
      if (list.length <= maxRects) return
      let best = Infinity, a = 0, b = 1
      for (let i = 0; i < list.length; i++) for (let j = i+1; j < list.length; j++) {
        const waste = area(join(list[i],list[j]))-area(list[i])-area(list[j])
        if (waste < best) [best,a,b] = [waste,i,j]
      }
      list[a] = join(list[a], list[b])
      list.splice(b, 1)
    }
    for (let y = 0; y < H; y++) {
      let from = -1
      for (let x = 0; x < W; x += xalign) {
        let dirty = false
        for (let i = y*W+x; i < y*W+Math.min(W,x+xalign); i++) if (before[i] !== after[i]) { dirty = true; break }
        if (dirty) { if (from < 0) from = x }
        else if (from >= 0) { add(from, x, y); from = -1 }
      }
      if (from >= 0) add(from, W, y)
    }
    return list.map(r => {
      const y = Math.floor(r.y/yalign)*yalign
      return {x:r.x, y, w:r.w, h: Math.min(H, Math.ceil((r.y+r.h)/yalign)*yalign)-y}
    })
  }

  const I = panel.interval
  const differs = (a,b) => { const x = render(a), y = render(b); return x !== y && Buffer.compare(x,y) !== 0 }
  const newDay = g => Math.floor(g/DAY) !== Math.floor((g-I)/DAY)

  // The first grid time after g whose picture differs, or the daily refresh,
  // found by looking at every grid point: no next-change arithmetic.
  function next(g) {
    const limit = Math.ceil((Math.floor(g/DAY)+1)*DAY/I)*I
    for (let at = g+I; at < limit; at += I) if (differs(g,at)) return at
    return limit
  }
  function fullAt(g) {
    if (!panel.block || newDay(g)) return true
    const span = I*panel.block
    for (let at = Math.ceil(Math.floor(g/span)*span/I)*I; at < g; at += I)
      if (newDay(at) || differs(at-I, at)) return false
    return true
  }
  // What one on-time wake at grid time g should do, with `shown` on the panel.
  function wake(g, shown) {
    const full = !shown || fullAt(g)
    const rects = full ? [{x:0,y:0,w:W,h:H}] : rectangles(render(shown), render(g))
    return {grid:g, full, rects, next: next(g)}
  }
  return {program, decoded, panel, clocks, scale, left, top, render, wake, phases}
}
