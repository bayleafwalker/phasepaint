// Night shift. Paint the station once, then cut each pigment into a binary
// mask. The two letters are separate moving cutouts even while they coincide.
const width = 160, height = 80
const ink = '#101630', iron = '#1b2948', edge = '#355471', steel = '#5684a0'
const brass = '#bd6544', copper = '#7f4046', amber = '#ffa452', glow = '#ffe391'
const mint = '#85ffe1', teal = '#2caaa7', spruce = '#1b5969'
const rose = '#ff7062', red = '#d74351', wine = '#7c324d'
const cream = '#fff6cc'

function stencil(w, h) {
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
    for (const [p, color] of pixels.entries()) if (color && (clock || color!==ink)) {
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

function station() {
  const art = stencil(width, height)
  const { box, line, disc } = art
  // The river behind the arched sorting hall. The distant city has a cooler
  // light than the two amber work lamps over the track.
  for (const [y,c] of [[0,'#1b2b55'],[7,'#264476'],[13,'#316390'],[19,'#49879c'],[24,'#7cbeb9']])
    box(c,0,y,160,8)
  for (const [x,y] of [[11,15],[19,6],[24,12],[31,8],[42,4],[51,6],[64,14],
    [77,6],[88,5],[95,12],[102,7],[109,16],[114,13]])
    box(y%2 ? cream : '#95cada',x,y)
  box(cream,19,5,1,3)
  box(cream,18,6,3)
  disc('#68a6b0',42,16,11)
  disc('#a4d5c6',42,16,9)
  disc('#ffdf9a',42,16,8)
  box('#6eabb4',47,14,16)
  box('#a2d4c8',35,20,18)
  box('#dfe6c5',29,21,15)
  for (let x=0; x<125; x++) {
    const y = 26 - Math.floor(6*Math.abs(Math.sin(x*.068))) + x%3
    box('#375d80',x,y,1,34-y)
  }
  for (let i=0; i<26; i++) {
    const x = 5*i, y = 28 - (i*i*11+i+7)%7
    box(iron,x,y,5,34-y)
    for (let j=1; j<=3; j++) box(iron,x+j-1,y-j,7-j*2)
    if (i%2===1) box(brass,x+1,y+1,2,2)
    if (i%3===0) box(amber,x+3,y+1,1,2)
  }
  box(ink,0,31,160,49)
  box(iron,0,32,160,42)
  box(ink,0,35,160,10)
  box(ink,92,28,26,26)
  // Roof trusses and lamp hoods.
  box(ink,0,0,160,3)
  for (const x of [1,66,117]) {
    box(ink,x,0,4,34)
    line(ink,x,17,x+15,2,3)
    line(ink,x,17,x-15,2,3)
    box(edge,x+3,18,1,12)
  }
  for (const x of [27,55]) {
    box(ink,x,0,1,18)
    box(ink,x-2,15,5,4)
    for (let j=0; j<5; j++) box(ink,x-j-3,18+j,7+2*j)
    box(brass,x-7,21,15)
    box(amber,x-6,22,13,2)
    box(cream,x-4,23,9)
    box(glow,x-2,24,5)
  }
  // An enamel sorting machine divides the belt into two chutes.
  box(ink,70,23,25,35)
  box(edge,72,21,21,36)
  box(spruce,74,26,17,6)
  for (const [r,c] of [[12,ink],[10,brass],[9,amber],[8,copper],[7,iron]])
    disc(c,82,21,r)
  for (const [x,y] of [[76,21],[78,17],[82,15],[86,17],[88,21]])
    box(glow,x,y)
  line(rose,82,21,86,18)
  disc(brass,82,21,2)
  box(cream,82,21)
  box(ink,70,29,25,27)
  for (const x of [72,90]) {
    box(copper,x,29,3,27)
    box(amber,x,29,1,26)
    box(glow,x,30,1,3)
  }
  box(ink,0,54,160,26)
  // Flywheels in the darkness underneath the mail belt.
  for (const [x,y,r] of [[17,71,16],[38,66,8],[55,71,11],[81,65,13],[104,76,11]]) {
    disc(iron,x,y,r)
    disc(edge,x,y,r-2)
    disc(ink,x,y,r-3)
    for (const [dx,dy] of [[1,0],[0,1],[.7,.7],[-.7,.7]]) {
      const u=Math.round(dx*(r-3)),v=Math.round(dy*(r-3))
      line(iron,x-u,y-v,x+u,y+v,2)
    }
    disc(edge,x,y,4)
    disc(iron,x,y,3)
    disc(steel,x,y,1)
  }
  box(ink,0,77,160,3)
  box(edge,0,76,160)
  box(iron,0,74,160,2)
  // Common conveyor, full mechanical silhouette and a thin gold track.
  box(ink,0,44,87,13)
  box(edge,0,46,83,9)
  box(iron,0,47,83,7)
  for (let x=3; x<83; x+=8) {
    disc(ink,x,50,3)
    disc(edge,x,50,2)
    box(steel,x-1,49,2)
  }
  box(amber,0,45,84,2)
  box(glow,0,45,84)
  for (let x=5; x<85; x+=14) box(brass,x,46,3)
  for (const x of [27,55]) {
    box(ink,x-4,56,9,6)
    box(copper,x-3,57,7,3)
    box(brass,x-2,57,5,2)
  }
  // Dark bevel, reflected edge and running light along each rail.
  for (const [dir,shade,mid,bright] of [[-1,spruce,teal,mint],[1,wine,red,rose]]) {
    const y = 39 + 21*dir
    for (const [a,b,c] of [[-3,7,ink],[-2,5,shade],[-1,3,mid],[0,1,bright]]) {
      for (let x=84; x<139; x++) {
        const shift = Math.min(21,Math.floor((x-84)*.8))
        box(c,x,39+dir*shift+a,1,b)
      }
    }
    for (const x of [96,106]) {
      const v = 39+dir*Math.min(21,Math.floor((x-84)*.8))
      line(bright,x-4,v+2*dir,x+2,v+2*dir,2)
      line(bright,x+2,v+2*dir,x+2,v-4*dir,2)
    }
    // Output cubby. A check or cross identifies the destination even in grey.
    box(ink,118,y-14,39,29)
    box(mid,118,y-13,38,26)
    box(bright,118,y-13,38)
    box(shade,118,y-11,37,23)
    box(ink,118,y-8,23,17)
    box(iron,118,y-7,22,14)
    box(bright,118,y+8,23)
    box(shade,119,y+10,31)
    box(ink,142,y-8,12,17)
    for (const x of [120,152]) for (const j of [-10,10]) box(bright,x,y+j)
    if (dir<0) {
      line(mint,143,y,146,y+3,2)
      line(mint,146,y+3,151,y-3,2)
    } else {
      line(rose,144,y-3,150,y+3,2)
      line(rose,150,y-3,144,y+3,2)
    }
  }
  return art.masks('station')
}

function envelope(clock, path) {
  const art = stencil(19,13)
  const {box,line} = art
  box(ink,0,0,19,13)
  box(amber,1,1,17,10)
  box(cream,1,1,17,8)
  line(amber,1,10,7,5)
  line(amber,17,10,11,5)
  line(ink,1,2,9,7)
  line(ink,17,2,9,7)
  box(rose,8,6,3,3)
  box(ink,9,9)
  return art.masks(clock,clock,path.map(([x,y])=>[x-9,y-6]))
}

// Flash the failed attempt above the letter. Both clocks can reach the
// same light independently. Between retries it sits behind the roof.
function signal(clock, binding, approach) {
  const pulse = stencil(13,3)
  pulse.line(rose,0,0,2,2,2)
  pulse.box(rose,6,0,2,3)
  pulse.line(rose,11,0,9,2,2)
  const path = Array.from({length:binding.poses},(_,i)=>{
    const step = binding.approach.findLast(e=>e.pose<=i)
    return step.kind==='delay' ? [approach[i][0]-6, i===step.pose ? 29 : 27] : [0,0]
  })
  return pulse.masks(clock+'-retry',clock,path)
}

export function painting(binding) {
  // Each halt under a lamp represents a failed attempt. Play at human scale.
  const approach = [
    11,14,19,24,27,27,27,
    30,35,41,48,53,55,55,55,
    58,64,70,76,81,81
  ].map(x=>[x,39])
  const departure = [[92,7],[96,10],[101,14],[106,18],[111,21],[117,21],[123,21],[127,21],[129,21],[129,21],[129,21]]
  const {branches,splitPose,poses} = binding
  if (approach.length!==splitPose || approach.length+departure.length!==poses) throw Error('Unexpected pose count')
  const clocks = branches.map(({clock})=>({id:clock}))
  const layers = [{id:'ground',kind:'plate',color:ink,rect:[0,0,width,height]}, ...station()]
  const events = []
  for (const {clock,outcome} of branches) {
    const dir = outcome === 'ack' ? -1 : 1
    const path = approach.concat(departure.map(([x,d])=>[x,39+dir*d]))
    layers.push(...signal(clock,binding,approach),...envelope(clock,path))
    events.push({id:outcome,clock,start:[splitPose,poses],end:[0,1]})
  }
  layers.push({id:'hood',color:ink,kind:'plate',rect:[0,0,13,3]})
  return {
    scene:{version:2,id:'letter-357',width,height,layers,clocks,events},
    drivers:clocks.map(({id})=>({id,seconds:[8,1],offset:[0,1]}))
  }
}
