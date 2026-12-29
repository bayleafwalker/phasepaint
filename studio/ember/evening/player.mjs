import {crc,edition} from './edition.mjs'
import {openMedia} from './media/index.mjs'

const area=3840*2160, cells=960*540,map=cells*4
export const end=648000

async function unpack(input,length=136+map,tag=0x31304346){
  const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const out=new Uint8Array(length)
  let pos=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(value.length>out.length-pos)throw Error('Oversized fuel map')
      out.set(value,pos)
      pos+=value.length
    }
  }finally{await reader.cancel()}
  const words=new DataView(out.buffer)
  if(pos!==out.length||words.getUint32(0,true)!==tag||
    words.getUint32(out.length-4,true)!==crc(out.subarray(0,-4)))throw Error('Damaged fuel map')
  return out
}

// The host supplies a trusted Blood module, the original PT01 and its
// bound fuel map. Allocate the Wasm arena once before creating any views.
export async function hearth(wasm,wire,compressed,readPlate,owners){
  const print=edition(wire,96*1024*1024)
  if(print.ground||compressed.length>3*1024*1024)throw Error('Unexpected hearth edition')
  const score=await unpack(compressed)
  if(!wire.every((v,i)=>score[4+i]===v))throw Error('Fuel belongs to another painting')
  const sum=new DataView(score.buffer).getUint32(score.length-4,true)
  let ids,ownerSum
  if(owners!==undefined){
    try{
      if(!(owners instanceof Uint8Array)||owners.length>1048576)throw Error('Oversized')
      const data=await unpack(owners,12+cells,0x3130574f)
      const words=new DataView(data.buffer)
      if(words.getUint32(4,true)!==sum)throw Error('Different fuel')
      ownerSum=words.getUint32(data.length-4,true)
      ids=data.subarray(8,-4)
      for(let i=0;i<cells;i++){
        if(ids[i]>3||!!ids[i]!==!!score[132+cells*2+i])throw Error('Invalid timber')
      }
    }catch(error){throw Error('Owner map rejected',{cause:error})}
  }
  const {instance}=await WebAssembly.instantiate(wasm)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const reserve=232+(ids?cells+2*map:0)+map+area*16+print.decoded+9*(129*8+8)
  const fuel=e.memory.grow(Math.ceil(reserve/65536))*65536
  const buffer=e.memory.buffer
  new Uint8Array(buffer,fuel,map).set(score.subarray(132,-4))
  const base=fuel+map,bed=base+area*4,frame=bed+area*4
  const next=frame+area*4
  const store=new Uint32Array(buffer,bed,area*3)
  const pixels=new Uint8ClampedArray(buffer,frame,area*4)
  const plates=[]
  let pos=next+area*4
  for(const [i,tile] of print.tiles.entries()){
    const data=await readPlate(i)
    if(crc(data)!==tile.packed)throw Error('Mixed plate '+i)
    const media=await openMedia(data,{maxDecodedBytes:tile.size,maxWidth:1280,maxHeight:720})
    if(media.profile!=='layers'||media.bytes.length!==tile.size)throw Error('Incorrect plate '+i)
    const table=pos
    pos+=129*8
    const args=[pos,tile.size/4,table,129]
    const body=new Uint8Array(buffer,pos,tile.size)
    body.set(media.bytes)
    if(!e.program_index(...args)||crc(body)!==tile.raw||
       !e.hearth_plate(...args,base,area,i))throw Error('Unusable plate '+i)
    plates.push(args)
    pos+=Math.ceil(tile.size/8)*8
  }
  const editionId=sum.toString(16).padStart(8,'0')
  const request=new Uint8Array(buffer,pos,80),values=new Uint32Array(buffer,pos+80,15)
  // Parsing another bookmark must never overwrite active controls.
  const local=new Uint32Array(buffer,pos+144,9)
  const boxes=new Uint32Array(buffer,pos+184,12)
  const owner=pos+232,field=owner+cells,scratch=field+map
  if(ids)new Uint8Array(buffer,owner,cells).set(ids)
  if(ids&&!e.hearth_support(fuel,map,owner,cells,boxes.byteOffset,12))throw Error('Owner support failed')
  let enabled=false,lastSample=-1,lastSparks=-1,damage=null
  let previous=-1,current=bed,pending=next,rows=0,grade=-1
  let drop=100,ember=100,glow=100
  function fill(destination,seconds,start,finish,x0=0,x1=960,y0=0,y1=540){
    // A single field suffices. It belongs to the staging pass until
    // every band has been consumed or a different request replaces it.
    if(enabled&&start===0&&!e.hearth_light(fuel,map,owner,cells,local.byteOffset,9,
        field,cells,scratch,cells,seconds,drop,ember,glow,BigInt(x0),BigInt(x1),BigInt(y0),BigInt(y1)))throw Error('Reflection failed')
    if(!e.hearth_band(base,area,fuel,map,destination,area,seconds,start,finish,drop,ember,glow,
        ids?owner:0,ids?cells:0,local.byteOffset,enabled?9:0,ids?field:0,ids?cells:0,BigInt(x0),BigInt(x1),BigInt(y0),BigInt(y1)))
      throw Error('Lighting failed')
  }
  function validate(sample,controls){
    const {age=null,drop=100,ember=100,glow=100,sparks=100}=controls
    if(!Number.isSafeInteger(sample)||sample<0||sample>end)throw RangeError('Outside the evening')
    if(age!==null&&(!Number.isInteger(age)||age<0||age>10800))throw RangeError('Invalid fuel age')
    if(Object.keys(controls).some(k=>!['age','drop','ember','glow','sparks','logs'].includes(k))||
       ![drop,ember,glow,sparks].every(v=>Number.isInteger(v)&&v>=0&&v<=100))
      throw RangeError('Invalid hearth control')
    const logs=controls.logs
    if(logs!==undefined){
      if(!ids||!Array.isArray(logs)||logs.length!==3)throw RangeError('Expected three logs')
      for(const entry of logs){
        if(!entry||Object.keys(entry).length!==3||
           ![entry.drop,entry.ember,entry.glow].every(v=>Number.isInteger(v)&&v>=0&&v<=100))
          throw RangeError('Invalid log settings')
      }
    }
    return {age,drop,ember,glow,sparks,logs}
  }
  return {
    bytes:buffer.byteLength,editionId,hasLogs:!!ids,
    get damage(){return damage},
    bookmark(sample,controls={}){
      const {age,drop,ember,glow,sparks,logs}=validate(sample,controls)
      const prefix=logs?'#v2.'+ownerSum.toString(16).padStart(8,'0'):'#v1.'+editionId
      const fields=[sample,age??'-',drop,ember,glow,sparks]
      if(logs)for(const log of logs)fields.push(log.drop,log.ember,log.glow)
      return prefix+'.'+fields.join(',')
    },
    restore(fragment){
      if(typeof fragment!=='string'||fragment.length>77||!fragment.startsWith('#'))
        throw RangeError('Invalid bookmark')
      const extended=fragment.startsWith('#v2.')
      const data=new TextEncoder().encode(fragment)
      if(data.length>77||extended&&!ids)throw RangeError('Invalid bookmark')
      request.set(data)
      if(!e.hearth_request(pos,data.length,extended?ownerSum:sum,pos+80,extended?15:6))
        throw RangeError('Invalid bookmark or different edition')
      const [sample,age,drop,ember,glow,sparks]=values
      const controls={age:age===10801?null:age,drop,ember,glow,sparks}
      if(extended)controls.logs=[6,9,12].map(i=>({drop:values[i],ember:values[i+1],glow:values[i+2]}))
      return {sample,controls}
    },
    draw(sample,controls={}){
      const state=validate(sample,controls)
      const seconds=state.age??Math.floor(sample/60)
      const key=(state.drop*101+state.ember)*101+state.glow
      const active=!!state.logs
      let x0=960,y0=540,x1=0,y1=0
      if(active)for(let i=0;i<3;i++){
        const log=state.logs[i],j=i*3
        if(local[j]!==log.drop||local[j+1]!==log.ember||local[j+2]!==log.glow){
          x0=Math.min(x0,boxes[i*4]);y0=Math.min(y0,boxes[i*4+1])
          x1=Math.max(x1,boxes[i*4+2]);y1=Math.max(y1,boxes[i*4+3])
          local[j]=log.drop;local[j+1]=log.ember;local[j+2]=log.glow
        }
      }
      damage=null
      if(key!==grade||active!==enabled||x1){
        // Clip destinations only. A piece from
        // above the box can still land in it. Only submit the clipped box.
        if(x1&&key===grade&&enabled&&seconds===previous){
          fill(current,seconds,0,4320,x0,x1,y0,y1)
          if(lastSample===sample&&lastSparks===state.sparks)
            damage=Object.freeze([x0*4,y0*4,(x1-x0)*4,(y1-y0)*4])
        }else previous=-1
        grade=key
        enabled=active
        drop=state.drop;ember=state.ember;glow=state.glow
        rows=0
      }
      if(seconds!==previous){
        if(seconds===previous+1&&rows){
          if(rows<4320)fill(pending,seconds,rows,4320)
          ;[pending,current]=[current,pending]
        }else fill(current,seconds,0,4320)
        rows=0
        previous=seconds
      }else if(!damage&&state.age===null&&seconds<6600&&rows<4320){
        fill(pending,seconds+1,rows,rows+180)
        rows+=180
      }
      const offset=(current-bed)/4
      if(damage){
        for(let y=y0*4;y<y1*4;y++){
          const left=y*3840+x0*4
          store.copyWithin(area+left,offset+left,offset+y*3840+x1*4)
        }
      }else{
        x0=0;x1=960;y0=0;y1=540
        store.copyWithin(area,offset,offset+area)
      }
      if(seconds<6600)for(const [i,args] of plates.entries()){
        if(!e.hearth_flame(...args,frame,area,i,BigInt(sample),seconds,state.sparks,
            BigInt(x0),BigInt(x1),BigInt(y0),BigInt(y1)))throw Error('Flame failed')
      }
      lastSample=sample;lastSparks=state.sparks
      return pixels
    }
  }
}
