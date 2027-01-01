import {node,button} from './common.mjs'
import {paint} from './media.mjs'
import {playback} from './time.mjs'

// A handout represents the authored cues, including crops and independent
// clock holds. Reading it never moves the audience's live clocks.
export async function handout(book,stage){
  const sheets=node('section')
  sheets.id='handout'
  const controls=node('div',null,'group')
  const live=document.querySelector('.page')
  const paused=stage.paused
  function leave(){
    sheets.remove()
    live.hidden=false
    stage.pause(paused)
    window.scrollTo(0,0)
    document.getElementById('inside').focus()
    document.removeEventListener('keydown',escape)
  }
  function escape(e){if(e.key==='Escape')leave()}
  controls.append(button('Back to talk',leave),button('Print / PDF',()=>window.print(),'primary'))
  sheets.append(controls)
  // Two readings of the same view should line up on paper, even if only
  // one of the explanations needs room for a longer passage.
  const view=slide=>slide.view??slide.id
  const compact=new Set(book.slides.filter(s=>s.title.length>45||s.body.length>200||
    s.body.split(/\r\n?|\n/).length>3).map(view))
  for(const [i,slide] of book.slides.entries()){
    const work=book.works.find(w=>w.id===slide.work)
    const player=await stage.reader(work.id)
    const session=playback(work,player)
    if(work.start)session.apply(0,work.start)
    session.apply(0,slide)
    const article=node('article')
    if(compact.has(view(slide)))article.className='dense'
    const canvas=node('canvas')
    const frame=session.frame(0,slide.waiting,slide.alt)
    paint(canvas,player,frame.pixels,slide.crop)
    canvas.setAttribute('role','img')
    canvas.setAttribute('aria-label',frame.alt)
    const top=node('div',null,'group')
    top.append(node('b',book.title+' · '+slide.chapter),node('span',(i+1)+' / '+book.slides.length))
    const caption=node('div')
    const heading=node('h2',slide.title),body=node('p',slide.body)
    heading.dir=body.dir='auto'
    caption.append(heading,body)
    article.append(top,canvas,caption,node('small',work.title+' · '+work.width+' × '+work.height))
    sheets.append(article)
  }
  stage.pause(true)
  live.hidden=true
  document.body.append(sheets)
  document.addEventListener('keydown',escape)
  window.scrollTo(0,0)
  controls.querySelector('button').focus()
}
