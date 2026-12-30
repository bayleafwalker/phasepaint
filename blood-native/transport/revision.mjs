// Inputs are the cached inflated program and patch bytes. Pin the digest
// from a trusted manifest. Keep the existing player alive until openProgram
// has accepted the result.
const LIMIT=32*1024*1024, HEADER=119, MAX_OPS=100000
const require=(ok,msg)=>{if(!ok)throw Error(msg)}
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
const hash=async bytes=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))

export async function applyRevision(base,patch,sha256,maxOutput=LIMIT){
  require(Number.isSafeInteger(maxOutput)&&maxOutput>=32&&maxOutput<=LIMIT,'Invalid output limit')
  require(base instanceof Uint8Array && base.length>=32 && base.length<=LIMIT,'Invalid base')
  require(patch instanceof Uint8Array && patch.length && patch.length<=LIMIT+65536,'Invalid patch')
  // Own both snapshots across awaits, including when given a Node Buffer.
  base=new Uint8Array(base)
  patch=new Uint8Array(patch)
  require(await hash(patch)===sha256,'Unexpected patch')
  let remaining=HEADER+maxOutput+8*MAX_OPS
  const stream=new Blob([patch]).stream().pipeThrough(new DecompressionStream('deflate'))
    .pipeThrough(new TransformStream({transform(chunk,controller){
      remaining-=chunk.byteLength
      require(remaining>=0,'Oversize patch body')
      controller.enqueue(chunk)
    }}))
  const body=new Uint8Array(await new Response(stream).arrayBuffer())
  const view=new DataView(body.buffer)
  const word=i=>view.getUint32(i,true)
  require(body.length>=HEADER && word(0)===0x3152464c,'Invalid patch header')
  const size=word(4), count=word(8)
  require(size>=32 && size<=maxOutput && !(size%4) && count>0 && count<=MAX_OPS &&
    body[108]<3 && word(109)===0x00088b1f,'Invalid patch fields')
  require(await hash(base)===hex(body.subarray(12,44)),'Incorrect base')
  const result=new Uint8Array(size)
  let pos=HEADER, out=0
  for(let i=0;i<count;i++){
    require(pos+8<=body.length,'Truncated operation')
    const from=word(pos), length=word(pos+4)
    pos+=8
    require(length>0 && out+length<=size,'Invalid operation length')
    if(from===0xffffffff){
      require(pos+length<=body.length,'Short literal')
      result.set(body.subarray(pos,pos+length),out)
      pos+=length
    }else{
      require(from+length<=base.length,'Copy outside base')
      result.set(base.subarray(from,from+length),out)
    }
    out+=length
  }
  const magic=new DataView(result.buffer).getUint32(0,true)
  require(pos===body.length && out===size && (magic===0x3142464c || magic===0x3144464c)
    && await hash(result)===hex(body.subarray(44,76)),'Unexpected result')
  return result
}
