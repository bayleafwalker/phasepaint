// Embedded figure for sites that load Wasm in a same-origin module worker.
// Transfer pixels only on demand. A hidden figure can stop asking entirely.
import {library} from './media.mjs'
import {playback,encodeView} from './time.mjs'

let ready
async function open(book){
  const work=book.works[0]
  const media=library(book,new URL('../',self.location.href))
  const session=playback(work,await media.open(work.id))
  session.apply(0,{vector:work.tracks.map(()=>[0,true])})
  if(work.start)session.apply(0,work.start)
  return session
}
self.onmessage=async({data})=>{
  try{
    if(data.book)ready=open(data.book)
    // Controls sent during the initial fetch resume in message order.
    const session=await ready
    const {at,position,play}=data
    if(position!=null||play!=null)session.set(at,[0],position,!!play)
    const {pixels,delay,alt,words}=session.frame(at)
    const rgba=pixels.slice()
    const view=session.current(at),[sample,running]=view.vector[0]
    self.postMessage({rgba,delay,sample,running,alt,detail:words[0],view:encodeView(view)},[rgba.buffer])
  }catch{self.postMessage({error:true})}
}
