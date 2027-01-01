// Cut a small indexed drawing into one mask per pigment. A matching
// ground plate can supply the background colour for static layers.
export function stencil(w, h, background = '#101630') {
  const pixels = Array(w * h)
  function box(c, x, y, a = 1, b = 1) {
    for (let j = Math.max(y, 0); j < Math.min(y + b, h); j++)
      for (let i = Math.max(x, 0); i < Math.min(x + a, w); i++) pixels[j*w+i] = c
  }
  function line(c, x, y, u, v, weight = 1) {
    const n = Math.max(Math.abs(x-u), Math.abs(y-v), 1)
    for (let i = 0; i <= n; i++)
      box(c, Math.round(x+(u-x)*i/n), Math.round(y+(v-y)*i/n), weight, weight)
  }
  function disc(c, x, y, r) {
    for (let j = -r; j <= r; j++) {
      const d = Math.floor(Math.sqrt(r*r + r/2 - j*j))
      box(c, x-d, y+j, d*2+1)
    }
  }
  function masks(prefix, clock, path) {
    const points = new Map()
    for (const [p, color] of pixels.entries()) if (color && (clock || color!==background)) {
      if (!points.has(color)) points.set(color, [])
      points.get(color).push([p % w, Math.floor(p/w)])
    }
    return [...points].map(([color, dots], i) => {
      const xs = dots.map(([x]) => x), ys = dots.map(([,y]) => y)
      const l = Math.min(...xs), t = Math.min(...ys)
      const a = Math.max(...xs) - l + 1, b = Math.max(...ys) - t + 1
      const mask = Buffer.alloc(a*b)
      for (const [x,y] of dots) mask[(y-t)*a+x-l] = 255
      const part = { id: prefix+'-'+i, rect:[l,t,a,b], coverage:mask.toString('base64'), color }
      return clock ? { ...part, kind:'pose', clock, path } : { ...part, kind:'mask' }
    })
  }
  return { box, line, disc, masks }
}
