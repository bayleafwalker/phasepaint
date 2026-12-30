// PR01. A request preserves a moment and which clocks still follow time.
import {open} from './core.mjs'
import {crc} from './media/index.mjs'

const u32=0xffffffff
function check(ok){
  if(!ok)throw new RangeError('Invalid or incompatible PR01 request')
}
function fields(obj,allowed){
  check(obj && [Object.prototype,null].includes(Object.getPrototypeOf(obj)) &&
    Object.keys(obj).every(k=>allowed.includes(k)))
}
function view(b){return new DataView(b.buffer,b.byteOffset,b.byteLength)}

export async function openEdition(input,options={}){
  if(input instanceof ArrayBuffer)input=new Uint8Array(input)
  check(input instanceof Uint8Array && input.length<=36*1024*1024 &&
    input.length<=(options.limits?.maxBytes??Infinity) && options.ground===undefined)
  const wire=new Uint8Array(input)
  const id=crc(wire),size=wire.length
  const scene=await open(wire,options)
  const {format,width,height,clocks}=scene.info
  if(!['LFB1','LFD1','PN01','QFP1','QFP2'].includes(format)){
    scene.close()
    throw RangeError('Unsupported request profile')
  }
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
      x+w<=width&&y+h<=height&&ow>0&&ow<=3440&&oh>0&&oh<=1440)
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
  return Object.freeze({...scene,save,restore})
}
