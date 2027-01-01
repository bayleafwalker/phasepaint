// Stream paired observations from cleared Living sources. The caller chooses
// the axis and both values. Preserve every other driver exactly.
import {inspect,render,validate} from './painting.mjs'
import {digest} from './store.mjs'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

export async function intervention(source,phases,clock,value) {
  validate(source)
  if(!source.clocks.some(c=>c.id===clock)) throw Error('Unknown clock')
  const after={...phases,[clock]:value}
  const frames=[]
  for(const vector of [phases,after]) {
    const {layers,activeEvents}=inspect(source,{phases:vector})
    const image=await render(source,{phases:vector})
    const ownership=await render(source,{phases:vector,mode:'ownership'})
    frames.push({phases:vector,activeEvents,layers,image,ownership})
  }
  const [a,b]=phases[clock], [c,d]=value
  if((BigInt(a)*BigInt(d)-BigInt(b)*BigInt(c))%(BigInt(b)*BigInt(d))===0n)
    throw Error('Expected distinct turns')
  return {sourceDigest:digest(source),clock,frames}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {source,phases,clock,value}=JSON.parse(readFileSync(0,'utf8'))
  console.log(JSON.stringify(await intervention(source,phases,clock,value)))
}
