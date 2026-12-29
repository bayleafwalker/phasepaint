// Start independently, with no stdin and no wall-clock signal from a peer.
import {nodeReader,fixture,observations} from './matrix.mjs'
const [id,mode]=process.argv.slice(2)
const draw=await nodeReader(id)
if(mode==='loop'){
  const {loop,hz}=fixture(id)
  let before=null
  for(let t=0;t<=loop;t++){
    const rgb=draw(Math.ceil(1000*t/hz))
    if(before?.equals(rgb))continue
    const index=Buffer.alloc(4)
    index.writeUInt32LE(t)
    process.stdout.write(index)
    process.stdout.write(rgb)
    before=rgb
  }
}else{
  for(const {b} of observations(Number(mode)))process.stdout.write(draw(b))
}
