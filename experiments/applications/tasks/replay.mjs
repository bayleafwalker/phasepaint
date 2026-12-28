import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {score} from './score.mjs'

export function replay(id,bytes){
  const result=score(id,bytes)
  if(!result.pass)throw Error('Replay requires a passing scene')
  if(!process.env.PLAYER)throw Error('Set PLAYER to the native Blood compiler and player')
  const scene=JSON.parse(Buffer.from(bytes).toString())
  const dir=mkdtempSync(join(tmpdir(),'harbour-replay-'))
  function run(args,input){
    const r=spawnSync(process.env.PLAYER,args,{input,env:{...process.env,PP_PACK_DIR:dir},
      timeout:15000,maxBuffer:6000000})
    if(r.error)throw r.error
    if(r.status!==0)throw Error(args.join(' ')+' failed '+r.stderr)
    return r.stdout
  }
  try{
    // At 144 Hz, tide turns in 64 samples. Its eight held poses therefore
    // last eight samples each. Watch visits all eight poses during each hold.
    const drivers=[{id:'tide',seconds:[4,9],offset:[0,1]},{id:'watch',seconds:[1,18],offset:[0,1]}]
    const pack=run(['--compile','144'],JSON.stringify({scene,drivers}))
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    const hash=createHash('sha256')
    const pixels=run(['--crop-stream','demo','64'])
    if(pixels.length!==64*scene.width*scene.height*4)throw Error('Wrong native frame size')
    hash.update(pixels)
    const digest=hash.digest('hex')
    if(digest!==result.framesSha256)throw Error('Native replay differs from the reference')
    return {id,samples:64,framesSha256:digest,lfbBytes:pack.length}
  }finally{rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [id,file]=process.argv.slice(2)
  if(statSync(file).size>2048)throw Error('Over 2,048 bytes')
  console.log(JSON.stringify(replay(id,readFileSync(file)),null,2))
}
