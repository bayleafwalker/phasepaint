// Sparse, local pose edits over a Blood-validated program. The original
// bytes remain available for undo, exact preview and unmodified exports.
export function currentEdit(program, owners, identity) {
  const words = new Uint32Array(program.copyProgram().buffer)
  const [, w, h, , count, layers, events, fill] = words
  const area = w * h, stride = 1720, original = 128
  const require = (condition, message) => { if (!condition) throw Error(message) }
  require(!events && count && count <= 5 && owners.length === area, 'Expected a mapped Current painting')
  const periods = Array.from({length: count}, (_, i) => words[8 + 3*i])
  periods.forEach((p, i) => require(p >= 2 && p <= 384 && words[9+3*i] === 1 && !words[10+3*i],
    'Unsupported clock profile'))
  const plate = new Uint32Array(area).fill(fill), active = new Uint8Array(area)
  const moving = []
  let at = 8+3*count
  for (let layer = 0; layer < layers; layer++) {
    const ink = words[at], clock = words[at+1], poses = words[at+2]
    const indexes = words.subarray(at+3, at+4+poses)
    require(clock === 64 ? !moving.length && poses === 1 : poses === periods[clock],
      'Unexpected layer order or pose count')
    if (clock !== 64) moving.push({at, clock, poses, indexes})
    for (let j = indexes[0]; j < indexes[poses]; j += 2) {
      const first = words[j], pixel = Math.floor(first/stride)*w + first%stride
      const end = pixel + words[j+1]-first
      if (clock === 64) plate.fill(ink, pixel, end)
      else for (let k=pixel; k<end; k++) {
        require(owners[k] === clock, 'Motion outside its ownership map')
        active[k]=1
      }
    }
    at = indexes[poses]
  }
  require(moving.length, 'No currents found')
  const blank = () => new Uint8Array(area).fill(original)
  function save(map) {
    require(map instanceof Uint8Array && map.length === area, 'Invalid brush size')
    const spans=[]
    for(let i=0;i<area;) {
      const code=map[i]
      if(code===original){i++;continue}
      const start=i
      while(i<area && map[i]===code) {
        require(active[i], 'Edit outside moving ink')
        i++
      }
      spans.push([start,i-start,code])
    }
    return {version:'phasepaint.current-edit/1',identity,spans}
  }
  function load(edit) {
    require(edit?.version==='phasepaint.current-edit/1' && edit.identity===identity,
      'These edits belong to a different painting or map')
    require(Array.isArray(edit.spans) && edit.spans.length<=area,'Invalid edits')
    const map=blank()
    let end=0
    for(const span of edit.spans) {
      require(Array.isArray(span) && span.length===3 && span.every(Number.isInteger),'Invalid stroke')
      const [start,n,code]=span
      require(start>=end && n>0 && start+n<=area && code>=0 && code<=255 && code!==original,
        'Invalid stroke bounds or pose')
      end=start+n
      map.fill(code,start,end)
    }
    save(map)
    return map
  }
  function groups(map) {
    const ids=new Map()
    for(let i=0;i<area;i++) if(map[i]!==original) {
      if(!ids.has(map[i])) ids.set(map[i],[])
      ids.get(map[i]).push(i)
    }
    return ids
  }
  function preview(tick, ids, pixels) {
    pixels.set(new Uint32Array(program.draw(tick).buffer))
    for(const [code,indices] of ids) {
      const shift=code-original
      const source=code===0 ? plate : new Uint32Array(program.drawPhases(
        periods.map(p=>[tick%p+shift,p])).buffer)
      for(const i of indices) pixels[i]=source[i]
    }
  }
  function rewrite(map) {
    // Layer index offsets are absolute word positions. Preserve all static
    // spans and every clock, including ink order used by lighting controls.
    save(map)
    const limit=33554432/4
    let out=new Uint32Array(Math.min(limit,words.length+4096))
    let used=moving[0].at
    out.set(words.subarray(0,used))
    function reserve(n) {
      require(used+n<=limit,'Program too large. Simplify the brush boundary.')
      if(used+n>out.length){
        const larger=new Uint32Array(Math.min(limit,Math.max(used+n,out.length*2)))
        larger.set(out);out=larger
      }
    }
    for(const {at,poses,indexes} of moving) {
      // A pixel shown at source t is needed at destination t minus the
      // brush offset. A hold emits no ink, exposing the static plate.
      const bins=Array.from({length:poses},()=>[])
      for(let t=0;t<poses;t++) for(let j=indexes[t];j<indexes[t+1];j+=2) {
        const first=words[j],width=words[j+1]-first
        const base=Math.floor(first/stride)*w+first%stride
        for(let x=0;x<width;) {
          const left=x,code=map[base+x++]
          while(x<width && map[base+x]===code)x++
          if(code!==0) bins[((t+original-code)%poses+poses)%poses].push((first+left)*2048+x-left)
        }
      }
      reserve(poses+4)
      out.set(words.subarray(at,at+3),used)
      const offsets=used+3
      used+=poses+4
      for(let t=0;t<poses;t++) {
        out[offsets+t]=used
        const bin=bins[t].sort((a,b)=>a-b)
        for(const v of bin) {
          const x=Math.floor(v/2048),end=x+v%2048
          if(used>out[offsets+t] && out[used-1]===x && x%stride) out[used-1]=end
          else { reserve(2);out[used++]=x;out[used++]=end }
        }
      }
      out[offsets+poses]=used
    }
    return new Uint8Array(out.buffer,0,used*4)
  }
  // LFD1 keeps the original word offsets. Right-align compact runs inside
  // each pose. On export Blood expands and checks the whole program again.
  function transport(plain) {
    const packed=plain.slice()
    const src=new Uint32Array(plain.buffer,plain.byteOffset,plain.length/4)
    packed[2]=68
    let pos=0
    function put(n){
      while(n>=128){packed[pos++]=(n&127)|128;n>>>=7}
      packed[pos++]=n
    }
    let at=8+3*count
    for(let i=0;i<layers;i++) {
      const poses=src[at+2],indexes=src.subarray(at+3,at+poses+4)
      for(let t=0;t<poses;t++){
        const start=indexes[t]*4, end=indexes[t+1]*4
        let previous=0
        pos=start
        for(let j=indexes[t];j<indexes[t+1];j+=2){
          const first=src[j],n=src[j+1]-first
          const left=Math.floor(first/stride)*w+first%stride
          put(left-previous+1);put(n);previous=left+n
        }
        const offset=end-(pos-start)
        packed.copyWithin(offset,start,pos)
        packed.fill(0,start,offset)
      }
      at=indexes[poses]
    }
    return packed
  }
  return {w,h,periods,active,owners,blank,save,load,groups,preview,rewrite,transport}
}
