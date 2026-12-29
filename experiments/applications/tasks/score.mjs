import {readFileSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {briefs,starter,rules} from './briefs.mjs'
import {validate} from '../../living/validate.mjs'
import {render} from '../../living/render.mjs'
import {activeEvents} from '../../living/drivers.mjs'
import {exportNative} from '../../living/native.mjs'

const x=[2,3,4,4,4,3,2,2],y=[4,4,4,5,6,6,6,5]
function target(id,k){
  switch(id){
    case 'west':return [12-k,4]
    case 'rise':return [3,9-k]
    case 'drift':return [1+k,1+k]
    case 'rest':return [2+Math.floor(k/2),4]
    case 'return':case 'crossing':return [2+Math.min(k,8-k),4]
    case 'orbit':return [x[k],y[k]]
    case 'watch':return [2+k-k%2,4]
    default:return [2+k,4]
  }
}

function expected(id,k,colour){
  const [a,b]=target(id,k)
  const pixels=Buffer.alloc(16*12*4,Buffer.from('163c60ff','hex'))
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
    if((id==='cutout'||id==='veiled')&&dx===0&&dy===1)continue
    pixels.writeUInt32BE(colour,4*((b+dy)*16+a+dx))
  }
  for(let row=0;row<12;row++)pixels.writeUInt32BE(0x392d43ff,4*(row*16+8))
  return pixels
}

export function score(id,bytes){
  if(!briefs.some(b=>b.id===id))throw Error('Unknown brief')
  const result={id,pass:false,checks:{},points:0}
  const check=(name,value)=>{
    result.checks[name]=Boolean(value)
    if(value)result.points++
  }
  try{
    if(bytes.length>2048)throw Error('Over 2,048 bytes')
    const scene=validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
    const [water,lamp,post]=scene.layers
    if(!same({...scene,layers:[],events:[]},{...starter,layers:[]})||scene.layers.length!==3||
       !same(water,starter.layers[0])||!same(post,starter.layers[2])||lamp.kind!=='pose'||
       lamp.id!=='lamp'||!same(lamp.rect,starter.layers[1].rect))throw Error('Keep the supplied harbour')
    check('validCanvas',true)
    const ink=parseInt(lamp.color.slice(1)+'ff',16)
    check('warmInk',ink>>>24>=192&&((ink>>>16)&255)>=96)
    const watch=id==='watch'||id==='veiled'
    check('cadence',lamp.path.length===8&&lamp.clock===(watch?'watch':'tide'))
    // Explicitly check hidden source pixels too. Foreground occlusion can
    // make an incorrectly cropped lamp look identical in the composite.
    check('geometry',lamp.path.length===8&&lamp.path.every(([dx,dy],i)=>same([2+dx,4+dy],target(id,i)))&&
      ((id==='cutout'||id==='veiled')?lamp.coverage==='//8A/w==':lamp.coverage===undefined))
    const hash=createHash('sha256')
    const hasDock=id==='crossing'||id==='veiled'
    let motion=true,events=hasDock?scene.events.length===1:scene.events.length===0
    if(hasDock&&events){
      const e=scene.events[0]
      events=e.id==='dock'&&e.clock===(watch?'watch':'tide')&&4n*BigInt(e.start[0])===3n*BigInt(e.start[1])&&
        8n*BigInt(e.end[0])===BigInt(e.end[1])
    }
    for(let i=0;i<8;i++)for(let j=0;j<8;j++){
      const phases={tide:[i,8],watch:[j,8]}
      const pixels=Buffer.from(render(scene,phases))
      hash.update(pixels)
      if(!pixels.equals(expected(id,watch?j:i,ink))){
        motion=false
        result.firstMismatch??={tide:i,watch:j}
      }
      const eventPhase=watch?j:i
      if(!same(activeEvents(scene,phases),hasDock&&(eventPhase===0||eventPhase>=6)?['dock']:[]))events=false
    }
    result.framesSha256=hash.digest('hex')
    check('pixels',motion)
    check('events',events)
    const {pack}=exportNative(scene,{exact:true,hz:144})
    result.packBytes=pack.length
    check('compiles',true)
    result.pass=result.points===7
  }catch(e){result.error=e.message}
  return result
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [id,file]=process.argv.slice(2)
  if(!id)console.log(JSON.stringify({rules,briefs,starter},null,2))
  else{
    const input=statSync(file).size>2048?Buffer.alloc(2049):readFileSync(file)
    const result=score(id,input)
    console.log(JSON.stringify(result,null,2))
    if(!result.pass)process.exitCode=1
  }
}
