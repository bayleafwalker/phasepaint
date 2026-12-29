import {spawn} from 'node:child_process'
export async function stream(dir,count,bytes,accept,op='--crop-stream',input){
  const p=spawn(process.env.PLAYER,[op,'demo',String(count)],{
    stdio:[input?'pipe':'ignore','pipe','inherit'],env:{...process.env,PP_PACK_DIR:dir},timeout:120000})
  const end=new Promise(resolve=>{
    p.once('error',resolve)
    p.once('close',(code,signal)=>resolve(code===0?null:Error('Player exit '+(signal||code))))
  })
  if(input){
    p.stdin.on('error',err=>{if(err.code!=='EPIPE')p.kill()})
    p.stdin.end(input)
  }
  let offset=0,tick=0
  const frame=Buffer.alloc(bytes)
  try{
    for await(const chunk of p.stdout){
      let pos=0
      while(pos<chunk.length){
        const n=Math.min(chunk.length-pos,bytes-offset)
        chunk.copy(frame,offset,pos,pos+n)
        pos+=n
        offset+=n
        if(offset===bytes){accept(frame,tick++);offset=0}
      }
    }
    const error=await end
    if(error)throw error
    if(offset||tick!==count)throw Error('Incomplete native loop')
  }finally{if(p.exitCode===null)p.kill()}
}
