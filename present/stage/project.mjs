// An editable project selects from the host's public views. File data can
// choose samples, labels and order. It cannot supply code, URLs or programs.
import {openCapture} from '../../experiments/materials/host/capture.mjs'

const format='phasepaint.slides/1'
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const exact=(x,keys)=>plain(x)&&Object.keys(x).every(k=>keys.includes(k))
const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)
const integer=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
function check(value,message='Invalid slide project'){
  if(!value)throw Error(message)
}

export function clipRecording(bytes,track){
  const capture=openCapture(bytes)
  check(capture.step*track.rate===1000&&capture.durationMs>=track.max*capture.step,
    'The rack needs the first eleven seconds at ten samples per second.')
  const values=Array.from({length:track.max+1},(_,i)=>{
    const reading=capture.at(i*capture.step).waiting
    check(reading?.unit==='messages'&&integer(reading.value,track.denominator-1),
      'This recording exceeds the sixty slots in the rack.')
    return reading.value
  })
  return values
}

function assets(works,slides){
  const used=new Set(slides.map(s=>s.work))
  return Object.fromEntries(works.filter(w=>used.has(w.id)).map(w=>[w.id,w.program.sha]))
}

export function writeProject(book){
  const slides=book.slides.map(s=>({
    id:s.id,view:s.view??s.id,title:s.title,body:s.body,
    ink:s.ink,vector:s.vector,waiting:s.waiting
  }))
  return JSON.stringify({format,art:assets(book.works,book.slides),slides})+'\n'
}

export function readProject(bytes,templates,works){
  check(bytes instanceof Uint8Array&&bytes.length<=256*1024)
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  check(exact(data,['format','art','slides'])&&data.format===format&&plain(data.art))
  check(Array.isArray(data.slides)&&data.slides.length>=1&&data.slides.length<=64)
  const ids=new Set()
  const slides=data.slides.map(row=>{
    check(exact(row,['id','view','title','body','ink','vector','waiting']))
    const {id,view,title,body,ink,vector,waiting}=row
    check(typeof id==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(id)&&!ids.has(id))
    ids.add(id)
    const template=templates.find(s=>s.id===view)
    check(template&&text(title,80)&&title.trim().length>0&&text(body,420))
    const work=works.find(w=>w.id===template.work)
    const slide={...template,id,view,title,body}
    delete slide.vector
    delete slide.ink
    if(ink!==undefined){
      check(ink===0||ink===1&&work.ink)
      slide.ink=ink
    }
    if(vector!==undefined){
      check(Array.isArray(vector)&&vector.length<=work.tracks.length&&vector.every((cell,i)=>
        Array.isArray(cell)&&cell.length===2&&integer(cell[0],work.tracks[i].max)&&typeof cell[1]==='boolean'))
      slide.vector=vector
    }
    if(waiting!==undefined){
      const track=work.tracks[0]
      check(track.values&&Array.isArray(waiting)&&waiting.length===track.max+1&&
        waiting.every(n=>integer(n,track.denominator-1)))
      slide.waiting=waiting
    }
    return slide
  })
  const expected=assets(works,slides)
  check(exact(data.art,Object.keys(expected))&&Object.entries(expected).every(([k,hash])=>data.art[k]===hash),
    'This project needs a different edition of its paintings.')
  return slides
}
