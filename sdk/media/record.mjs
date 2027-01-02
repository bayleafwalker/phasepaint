// PR01 uses the verified media identity and the declared clock order.
// Shared by the SDK and the self-contained revision editor.
const u32=0xffffffff
function check(ok){
  if(!ok)throw new RangeError('Invalid or incompatible PR01 request')
}
function fields(obj,allowed){
  check(obj && [Object.prototype,null].includes(Object.getPrototypeOf(obj)) &&
    Object.keys(obj).every(k=>allowed.includes(k)))
}
function view(b){return new DataView(b.buffer,b.byteOffset,b.byteLength)}

export function requestCodec({id,size,width,height,clocks,coverage,large=false},crc){
  // Large canvases may be shown at their own size.
  const widest=large?Math.max(3440,width):3440,tallest=large?Math.max(1440,height):1440
  function save(r={}){
    fields(r,['sample','viewport','outputWidth','outputHeight','phases'])
    const {sample=0n,viewport={},phases={}}=r
    fields(viewport,['x','y','width','height'])
    fields(phases,clocks)
    const {x=0,y=0,width:w=width,height:h=height}=viewport
    const {outputWidth:ow=w,outputHeight:oh=h}=r
    check((typeof sample==='bigint'||Number.isSafeInteger(sample)) &&
      sample>=0 && BigInt(sample)<1n<<64n)
    const dimensions=[x,y,w,h,ow,oh]
    check(dimensions.every(Number.isSafeInteger)&&x>=0&&y>=0&&w>0&&h>0&&
      x+w<=width&&y+h<=height&&ow>0&&ow<=widest&&oh>0&&oh<=tallest)
    if(coverage)check(x>=coverage.x&&y>=coverage.y&&x+w<=coverage.x+coverage.width&&
      y+h<=coverage.y+coverage.height)
    const names=clocks.filter(k=>Object.hasOwn(phases,k))
    const b=new Uint8Array(48+56*names.length),v=view(b)
    b.set([80,82,48,49])
    v.setUint32(4,id,true)
    v.setUint32(8,size,true)
    v.setBigUint64(12,BigInt(sample),true)
    dimensions.forEach((value,i)=>v.setUint32(20+4*i,value,true))
    let at=44
    for(const name of names){
      const p=phases[name]
      check(Array.isArray(p)&&p.length===2)
      const [n,d]=p
      for(const value of [n,d])check((Number.isSafeInteger(value)||typeof value==='bigint')&&value>=0&&value<=u32)
      check(n<d)
      for(let j=0;j<name.length;j++)b[at+j]=name.charCodeAt(j)
      v.setUint32(at+48,Number(n),true)
      v.setUint32(at+52,Number(d),true)
      at+=56
    }
    v.setUint32(at,crc(b.subarray(0,at)),true)
    return b
  }
  function restore(b){
    check(b instanceof Uint8Array&&b.length>=48&&b.length<=48+56*clocks.length&&(b.length-48)%56===0)
    const v=view(b),read=i=>v.getUint32(i,true)
    const phases=Object.create(null)
    for(let i=44;i<b.length-4;i+=56){
      let name=''
      for(let j=0;j<48&&b[i+j];j++)name+=String.fromCharCode(b[i+j])
      phases[name]=[read(i+48),read(i+52)]
    }
    const r={sample:v.getBigUint64(12,true),...(clocks.length?{phases}:{}),viewport:{
      x:read(20),y:read(24),width:read(28),height:read(32)},outputWidth:read(36),outputHeight:read(40)}
    // Canonical round trip checks identity, CRC, padding, duplicates and order.
    const expected=save(r)
    check(expected.length===b.length&&expected.every((v,i)=>v===b[i]))
    return r
  }
  return Object.freeze({save,restore})
}

// Invert the portable pixel-centre rule once for each axis. A coordinate
// can cover multiple output pixels, fall between centres, or be off camera.
export function displayGrid(world,{viewport,outputWidth:w,outputHeight:h}){
  const {x,y,width,height}=viewport
  check([world.width,world.height,x,y,width,height,w,h].every(Number.isSafeInteger)&&
    world.width<=1720&&world.height<=720&&x>=0&&y>=0&&width>0&&height>0&&
    x+width<=world.width&&y+height<=world.height&&w>=1&&h>=1&&w<=3440&&h<=1440)
  function axis(origin,extent,count){
    const map=new Uint16Array(count),hits=new Uint16Array(extent)
    for(let i=0;i<count;i++){
      const local=Math.floor((2*i+1)*extent/(2*count))
      hits[local]++
      map[i]=origin+local
    }
    return {map,hits}
  }
  const cols=axis(x,width,w),rows=axis(y,height,h)
  return {
    request:{viewport:{x,y,width,height},outputWidth:w,outputHeight:h},
    pixels(u,v){
      if(u<x||u>=x+width||v<y||v>=y+height)return -1
      return cols.hits[u-x]*rows.hits[v-y]
    },
    project(source,target){
      check(source instanceof Uint32Array&&source.length===world.width*world.height&&
        target instanceof Uint32Array&&target.length===w*h&&target.buffer!==source.buffer)
      for(let j=0;j<h;j++){
        const row=rows.map[j]*world.width
        for(let i=0;i<w;i++)target[j*w+i]=source[row+cols.map[i]]
      }
    }
  }
}
