// Two trusted, fixed editions. The host supplies elapsed milliseconds and a branch.
// No timers, wall clock, evaluation of user code, network activity after opening or audio.
const editions = {
  talvisatama: '2fbb0d53f6a1307916420c45897ae65e3cec8862ec4e69b650aa187b9b875be6',
  kipinakoski: '0da2524faa5def6bd85831b9e3e6b5255be25b9fba0bc8cd968446bf12c08372'
}

async function limited(stream, limit) {
  const reader = stream.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) {
        await reader.cancel()
        throw new RangeError('Oversized harbour packet')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let pos = 0
  for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.length }
  return bytes
}

async function readEdition(name) {
  if (typeof name !== 'string' || !Object.hasOwn(editions,name)) throw Error('Unknown painting')
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to verify the painting')
  const url = new URL('./packs/' + name + '.harbour.gz', import.meta.url)
  const response = await fetch(url)
  if (!response.ok || !response.body) throw Error('Missing painting (' + response.status + ')')
  // Some static servers use the .gz suffix as HTTP Content-Encoding.
  // Fetch has already decoded that layer. Verify the same digest in both cases.
  const limit = 8 * 1024 * 1024
  const encoded = response.headers.has('content-encoding')
  const wire = await limited(response.body, encoded ? limit : 2 * 1024 * 1024)
  let bytes = wire
  if (wire[0]===0x1f && wire[1]===0x8b) {
    if (wire.length > 2 * 1024 * 1024) throw new RangeError('Oversized harbour packet')
    const stream = new Blob([wire]).stream().pipeThrough(new DecompressionStream('gzip'))
    bytes = await limited(stream, limit)
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if (Array.from(digest, b=>b.toString(16).padStart(2,'0')).join('') !== editions[name])
    throw Error('Mismatched harbour edition')
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1)
    throw Error('This edition requires little-endian typed arrays')
  const length = new DataView(bytes.buffer).getUint32(4,true)
  const scene = JSON.parse(new TextDecoder().decode(bytes.subarray(8,8+length)))
  const start = 8 + Math.ceil(length/8)*8
  function block(index, Type=Uint8Array) {
    const [offset,size] = scene.blocks[index]
    return new Type(bytes.buffer, start+offset, size/Type.BYTES_PER_ELEMENT)
  }
  return {scene, block}
}

// Scan each bit mask once. Subsequent layers share the ordered address list.
function regions(block) {
  const regions = new Map()
  return id => {
    if (!regions.has(id)) {
      const bits = block(id)
      let count = 0
      for (let b of bits) while (b) { count++; b &= b-1 }
      const indices = new Uint32Array(count)
      let cursor = 0
      for (let offset=0; offset<bits.length; offset++) {
        let b = bits[offset]
        while (b) {
          indices[cursor++] = 8*offset+31-Math.clz32(b & -b)
          b &= b-1
        }
      }
      regions.set(id,indices)
    }
    return regions.get(id)
  }
}

function undelta(array, stride=array.length) {
  for (let start=0; start<array.length; start+=stride)
    for (let i=start+1; i<start+stride; i++) array[i] += array[i-1]
  return array
}

function phaseTables(block) {
  const cache = new Map()
  return id => {
    if (!cache.has(id)) {
      const packed = block(id)
      const table = new Uint8Array(packed.length)
      const half = packed.length/2
      for (let i=0; i<half; i+=64) {
        let shade = 0
        for (let j=0; j<64; j++) {
          shade = (shade+packed[i+j]) & 255
          table[2*i+j] = shade
          table[2*i+64+j] = 63-shade+packed[half+i+j]
        }
      }
      packed.set(table)
      cache.set(id,packed)
    }
    return cache.get(id)
  }
}

// A per-layer colour table makes the hot path one lookup per covered pixel.
// Uint8ClampedArray implements the required nearest-even byte conversion.
function material(layer, bank) {
  const {palette, ids, mask, block, phases, frames, lights} = bank
  const indices = layer.kind === 'cycle' ? undelta(block(layer.path,Int32Array)) : mask(layer.mask)
  bank.touch?.(indices)
  const pulse = layer.signal && lights[layer.signal]
  const target = bank.words
  if (layer.kind === 'cycle') {
    const alpha = layer.opacity ?? 1
    const n = layer.colors.length
    const bytes = new Uint8ClampedArray(4*n*256)
    const table = new Uint32Array(bytes.buffer)
    for (let i=0; i<n*256; i++) {
      const rgb = layer.colors[i >> 8]
      for (let c=0; c<3; c++) bytes[4*i+c] = palette[3*(i&255)+c]*(1-alpha)+rgb[c]*alpha
      bytes[4*i+3] = 255
    }
    return tick => {
      let k = (n-Math.floor(tick*layer.cycles*n/frames)%n)%n
      for (let j=0; j<indices.length; j++) {
        const pos = indices[j]
        target[pos] = table[(k<<8)+ids[pos]]
        if (++k===n) k=0
      }
    }
  }
  const ripple = layer.kind==='ripple'
  const n = ripple ? 64*256 : 256
  const bytes = new Uint8ClampedArray(4*n)
  const table = new Uint32Array(bytes.buffer)
  const colors = pulse ? new Float64Array(3*n) : null
  for (let i=0; i<n; i++) {
    const offset = (i>>8)*(2/63)-1
    for (let c=0; c<3; c++) {
      const v = palette[3*(i&255)+c] + (ripple ? offset*layer.delta[c] : 0)
      if (colors) colors[3*i+c]=v
      bytes[4*i+c]=v
    }
    bytes[4*i+3]=255
  }
  const dim = layer.dim
  function relight(tick) {
    const off = (1-pulse[tick])*(layer.strength ?? 1)
    const on = ripple ? pulse[tick] : 1-off
    for (let i=0; i<n; i++)
      for (let c=0; c<3; c++) bytes[4*i+c]=colors[3*i+c]*on+dim[c]*off
  }
  if (!ripple) return tick => {
    relight(tick)
    for (let j=0; j<indices.length; j++) {
      const pos=indices[j]
      target[pos]=table[ids[pos]]
    }
  }
  const groups = layer.groups.map(phases)
  const addresses = undelta(block(layer.phase,Int16Array))
  const shade = new Uint16Array(512)
  return tick => {
    if (pulse) relight(tick)
    for (let k=0; k<512; k++) shade[k]=groups[k>>7][128*tick+(k&127)]<<8
    for (let j=0; j<indices.length; j++) {
      const pos = indices[j]
      target[pos] = table[shade[addresses[j]]+ids[pos]]
    }
  }
}

// Snapshot all source pixels for a flake layer before writing. Coincident
// particles use the last painter's colour, without accumulating extra opacity.
function particles(layer,{block,frames,width,height,bytes,words}) {
  const {count,shape,cycles,color,fade} = layer
  const x = undelta(block(layer.x,Int16Array),frames)
  const y = undelta(block(layer.y,Int16Array),frames)
  const points = block(layer.points,Float64Array)
  const targets = new Uint32Array(count*shape.length)
  const painted = new Uint8ClampedArray(4*targets.length)
  const inks = new Uint32Array(painted.buffer)
  return (tick,weather) => {
    const phase=tick/frames*cycles
    let j=0
    for (let i=0; i<count; i++) {
      const at = i*frames+tick
      const t = (phase+points[i])%1
      const opacity = points[count+i]*Math.min(1,Math.min(t,1-t)*(1/fade))*weather
      for (let k=0; k<shape.length; k++) {
        const [dx,dy,gain] = shape[k]
        const pos = (y[at]+dy+height)%height*width+(x[at]+dx+width)%width
        const a = opacity*gain
        targets[j]=pos
        for (let c=0; c<3; c++) painted[4*j+c]=bytes[4*pos+c]*(1-a)+color[c]*a
        painted[4*j+3]=255
        j++
      }
    }
    for (let i=0; i<j; i++) words[targets[i]]=inks[i]
  }
}

function curve(keys, age, idle) {
  if (age===undefined || age<keys[0][0]) return idle
  for (let i=1; i<keys.length; i++) {
    const [t2,b] = keys[i]
    if (age<t2) {
      const [t1,a]=keys[i-1]
      return a+(b-a)*((age-t1)/(t2-t1))
    }
  }
  return keys.at(-1)[1]
}

function state(timeline, time, branch) {
  const ages = Object.create(null)
  const values = {...timeline.axes}
  for (const event of timeline.events)
    if (time>=event.at_ms && (!event.branches || event.branches.includes(branch)))
      ages[event.id]=time-event.at_ms
  // These pinned editions store their inputs before dependent signals.
  for (const [id,node] of Object.entries(timeline.signals)) {
    switch (node.op) {
      case 'curve': values[id]=curve(node.keys,ages[node.event],node.idle); break
      case 'mix': values[id]=(1-node.weight)*values[node.a]+node.weight*values[node.b]; break
      case 'invert': values[id]=1-values[node.input]; break
      case 'product': values[id]=node.inputs.reduce((v,k)=>v*values[k],1); break
    }
  }
  return {ages,values}
}

function wave(spec,indices,{block,bytes}) {
  // Signed increments recover unsigned arrival times modulo 65536.
  const delay=undelta(block(spec.time,Uint16Array))
  const hue=undelta(block(spec.hue,Int16Array))
  const ink=block(spec.ink,Float32Array), pulse=block(spec.pulse,Float32Array)
  // Group by first arrival. Only the interval currently on screen is visited.
  let latest=0
  for (const ms of delay) latest=Math.max(latest,ms)
  const ends=new Uint32Array(latest+2)
  for (const ms of delay) ends[ms+1]++
  undelta(ends)
  const order=new Uint32Array(indices.length), cursor=ends.slice()
  for (let i=0; i<indices.length; i++) order[cursor[delay[i]]++]=i
  const f=Math.fround
  return (strength,ages) => {
    const age=ages[spec.event]
    if (age===undefined || age>latest+pulse.length-1) return
    const gain=f(strength)
    const first=ends[Math.max(0,age-pulse.length+1)]
    const last=ends[Math.min(latest,age)+1]
    for (let i=first; i<last; i++) {
      const j=order[i], a=f(pulse[age-delay[j]]*gain)
      const pos=4*indices[j], color=3*hue[j]
      for (let c=0; c<3; c++) bytes[pos+c]=f(bytes[pos+c]+f(ink[color+c]*a))
    }
  }
}

function effect(spec,bank) {
  const {mask,bytes,width,original,patchRows}=bank
  const indices=mask(spec.mask)
  bank.touch?.(indices)
  if (spec.op==='wave') return wave(spec,indices,bank)
  if (spec.op==='patch') {
    const [top,bottom]=spec.rows
    const offset=4*(spec.offset[1]*width+spec.offset[0])
    if (patchRows) return rowPatch(indices,bank,top,bottom,offset)
    const f=Math.fround
    const depth=Float32Array.from(indices,pos=>(Math.floor(pos/width)-top)/(bottom-top))
    return level => {
      if (!level) return
      const front=f(level*9)
      for (let i=0; i<indices.length; i++) {
        const a=Math.min(1,f(front-depth[i]*8))
        if (a<=0) continue
        const pos=4*indices[i]
        for (let c=0; c<3; c++) {
          const old=bytes[pos+c]
          bytes[pos+c]=f(old+f((original[pos+offset+c]-old)*a))
        }
      }
    }
  }
  const table=new Uint8ClampedArray(3*256)
  return level => {
    if (colorTable(spec,level,table)) paintColor(bytes,indices,table)
  }
}

function rowPatch(indices,{bytes,words,width,original},top,bottom,offset) {
  const f=Math.fround
  const plate=new Uint32Array(original.buffer)
  const sourceOffset=offset/4
  const rows=[]
  for (let first=0; first<indices.length;) {
    const row=Math.floor(indices[first]/width)
    let end=first+1
    while (end<indices.length && indices[end]<(row+1)*width) end++
    rows.push({first,end,depth:f((row-top)/(bottom-top))})
    first=end
  }
  return level=>{
    if (!level) return
    const front=f(level*9)
    for (const {first,end,depth} of rows) {
      const a=Math.min(1,f(front-depth*8))
      if (a<=0) break
      if (a===1) {
        for (let i=first; i<end; i++) {
          const pos=indices[i]
          words[pos]=plate[pos+sourceOffset]
        }
      } else {
        for (let i=first; i<end; i++) {
          const pos=4*indices[i]
          for (let c=0; c<3; c++) {
            const old=bytes[pos+c]
            bytes[pos+c]=f(old+f((original[pos+offset+c]-old)*a))
          }
        }
      }
    }
  }
}

function colorTable(spec,level,table) {
  const amount=level-(spec.neutral??0)
  if (!amount) return false
  for (let c=0; c<3; c++) for (let i=0; i<256; i++) {
    const change=spec.op==='add' ? spec.delta[c] : (spec.color[c]-i)*spec.strength
    table[c*256+i]=i+amount*change
  }
  return true
}

function paintColor(bytes,indices,table) {
  for (let i=0; i<indices.length; i++) {
    const pos=4*indices[i]
    bytes[pos]=table[bytes[pos]]
    bytes[pos+1]=table[256+bytes[pos+1]]
    bytes[pos+2]=table[512+bytes[pos+2]]
  }
}

// Partition adjacent point operations into disjoint regions. A region can
// compose its byte tables exactly, clamping after each authored operation.
// Neighborhood reads such as a patch are boundaries and keep their order.
function mergeColors(specs,{mask,bytes,touch}) {
  const count=1<<specs.length
  const membership=new Uint8Array(bytes.length/4)
  let visits=0
  for (const [i,spec] of specs.entries()) {
    const indices=mask(spec.mask)
    touch?.(indices)
    visits+=indices.length
    for (const pixel of indices) membership[pixel]|=1<<i
  }
  const sizes=new Uint32Array(count)
  for (const key of membership) sizes[key]++
  if (membership.length-sizes[0]===visits) return
  const groups=[]
  const indices=new Array(count)
  for (let key=1; key<count; key++) if (sizes[key]) {
    const pixels=new Uint32Array(sizes[key])
    groups.push({key,pixels,table:new Uint8Array(768)})
    indices[key]=pixels
  }
  sizes.fill(0)
  for (let i=0; i<membership.length; i++) {
    const key=membership[i]
    if (key) indices[key][sizes[key]++]=i
  }
  const tables=specs.map(()=>new Uint8ClampedArray(768))
  return values=>{
    let active=0
    for (const [i,spec] of specs.entries())
      if (colorTable(spec,values[spec.signal],tables[i])) active|=1<<i
    if (!active) return
    for (const {key,pixels,table} of groups) {
      let bits=key&active
      if (!bits) continue
      let first=bits&-bits
      const base=tables[31-Math.clz32(first)]
      bits^=first
      if (!bits) {
        paintColor(bytes,pixels,base)
        continue
      }
      table.set(base)
      while (bits) {
        first=bits&-bits
        const next=tables[31-Math.clz32(first)]
        for (let c=0; c<768; c+=256)
          for (let i=c; i<c+256; i++) table[i]=next[c+table[i]]
        bits^=first
      }
      paintColor(bytes,pixels,table)
    }
  }
}

function compileEffects(specs,bank,strategy) {
  const sequential = spec => {
    const paint=effect(spec,bank)
    return (values,ages)=>paint(values[spec.signal],ages)
  }
  if (strategy==='sequential') return specs.map(sequential)
  const result=[]
  for (let start=0; start<specs.length;) {
    let end=start
    while (end<specs.length && end<start+8 && ['add','tint'].includes(specs[end].op)) end++
    if (end===start) end++
    const group=specs.slice(start,end)
    const merged=group.length>2 && mergeColors(group,bank)
    if (merged) result.push(merged)
    else for (const spec of group) result.push(sequential(spec))
    start=end
  }
  return result
}

function damageRegions(width,height) {
  const size=64
  const cols=Math.ceil(width/size), rows=Math.ceil(height/size)
  const marked=new Uint8Array(cols*rows)
  return {
    touch(indices) {
      for (const pos of indices) {
        const col=Math.floor((pos%width)/size), row=Math.floor(pos/width/size)
        marked[row*cols+col]=1
      }
    },
    rectangles() {
      // Join contiguous tiles horizontally, then identical stretches of the
      // adjacent rows. Every rectangle stays inside the painting.
      const rects=[]
      let previous=new Map()
      for (let row=0; row<rows; row++) {
        const current=new Map()
        for (let col=0; col<cols;) {
          if (!marked[row*cols+col]) {col++; continue}
          let end=col+1
          while (end<cols && marked[row*cols+end]) end++
          const x=col*size, y=row*size
          const w=Math.min(width,end*size)-x, h=Math.min(height,y+size)-y
          const id=col*cols+end
          const prior=previous.get(id)
          if (prior) {
            prior.height+=h
            current.set(id,prior)
          } else {
            const rect={x,y,width:w,height:h}
            current.set(id,rect)
            rects.push(rect)
          }
          col=end
        }
        previous=current
      }
      return Object.freeze(rects.map(Object.freeze))
    }
  }
}

export async function openHarbour(name='talvisatama',{colors='sequential',damage=false,patchRows=true}={}) {
  if (colors!=='sequential' && colors!=='merged') throw Error('Unknown colour strategy')
  const {scene,block}=await readEdition(name)
  const {timeline,frames,fps}=scene
  const [width,height]=scene.size
  const durationMs=timeline.duration_ms
  const branches=Object.freeze(Object.keys(timeline.branches))
  const ids=block(scene.plate), palette=block(scene.palette)
  const original=new Uint8ClampedArray(ids.length*4)
  for (let i=0; i<ids.length; i++) {
    for (let c=0; c<3; c++) original[4*i+c]=palette[3*ids[i]+c]
    original[4*i+3]=255
  }
  const bytes=new Uint8ClampedArray(original.length)
  const words=new Uint32Array(bytes.buffer)
  const lights=Object.fromEntries(Object.entries(scene.lights).map(([k,id])=>[k,block(id,Float64Array)]))
  const dirty=damage && scene.materials.every(layer=>layer.kind!=='snow') ? damageRegions(width,height) : null
  const bank={width,height,block,frames,ids,palette,lights,bytes,words,original,patchRows,
    mask:regions(block),phases:phaseTables(block),touch:dirty?.touch}
  const layers=[], snow=[]
  for (const layer of scene.materials) {
    if (layer.kind==='snow') snow.push(particles(layer,bank))
    else layers.push(material(layer,bank))
  }
  // The host exposes no axis overrides. Skip masks whose fixed gain is zero.
  const specs=scene.effects.filter(s=>s.op!=='add' || timeline.axes[s.signal]!==s.neutral)
  const effects=compileEffects(specs,bank,colors)
  const dirtyRects=dirty?.rectangles()??null
  function wrapped(ms) {
    if (!Number.isFinite(ms) || Math.abs(ms)>Number.MAX_SAFE_INTEGER)
      throw new RangeError('Expected finite elapsed milliseconds in the safe integer range')
    return (Math.floor(ms)%durationMs+durationMs)%durationMs
  }
  function local(tick) {
    bytes.set(original)
    for (const paint of layers) paint(tick)
  }
  function history(time,tick,branch) {
    const {ages,values}=state(timeline,time,branch)
    for (const paint of effects) paint(values,ages)
    for (const paint of snow) paint(tick,values[scene.snow])
  }
  function draw(ms,branch=timeline.default_branch) {
    const time=wrapped(ms)
    if (!branches.includes(branch)) throw Error('Unknown branch')
    const tick=Math.floor(time*fps/1000)%frames
    local(tick)
    history(time,tick,branch)
    return bytes
  }
  function drawPair(ms,first,second) {
    const time=wrapped(ms)
    if (![first,second].every(out=>out instanceof Uint8ClampedArray &&
         out.length===bytes.length && out.buffer!==bytes.buffer) || first.buffer===second.buffer)
      throw Error('Expected two separate full RGBA8 output buffers')
    const tick=Math.floor(time*fps/1000)%frames
    local(tick)
    // The second output holds the local layers until the first history is
    // complete. No third frame-sized allocation is needed.
    second.set(bytes)
    history(time,tick,branches[0])
    first.set(bytes)
    bytes.set(second)
    history(time,tick,branches[1])
    second.set(bytes)
  }
  return Object.freeze({width,height,branches,durationMs,draw,drawPair,dirtyRects})
}
