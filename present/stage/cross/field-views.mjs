import {render} from '../../../experiments/living/render.mjs'
import {ferry} from '../../../experiments/living/ferry/scene.mjs'
import {harbour} from '../post/scene.mjs'
import {painting} from '../counter/scene.mjs'
import {bind} from '../counter/bind.mjs'

// Poppler prints the alternative text of tagged pictures separately from
// text drawn on the sheet. Do not count the caption as a picture label.
export function taggedFigures(structure){
  return structure.split('\n').filter(row=>/^\s*Figure\b/.test(row)).map(row=>{
    const alt=row.match(/\["(.+)"\]\s*$/)?.[1]
    if(!alt?.trim())throw Error('Missing picture description')
    return alt
  })
}

// Render the four intended pictures independently of the editor and its
// compiled programs. These cues and the crop also identify swapped sheets.
export function pictures(work='harbour'){
  const rgb=(scene,turns,x=0,y=0,w=scene.width,h=scene.height)=>{
    const source=render(scene,turns)
    const result=Buffer.alloc(w*h*3)
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const offset=((y+j)*scene.width+x+i)*4
      result.set(source.subarray(offset,offset+3),(j*w+i)*3)
    }
    return result
  }
  if(work==='counter'){
    const {scene}=painting(bind())
    const belts=(a,b)=>rgb(scene,{ordinary:[a,176],priority:[b,176]})
    return [belts(0,0),belts(14,14),belts(168,168),belts(168,14)]
  }
  if(work!=='harbour')throw Error('Unknown field study')
  const still=[0,1],turn={crossing:[1,4],current:still,wind:still}
  const boat=ferry(),office=harbour()
  const pier=rgb(boat,turn)
  const cabin=rgb(boat,turn,28,22,92,46)
  const rack=n=>rgb(office,{mail:[n,61],lamp:still,water:still})
  return [pier,cabin,rack(57),rack(49)]
}

// Serialised for execution in the browser. The probes examine the real
// selection boxes after the system fonts have settled.
export async function measureText(el){
  await document.fonts.ready
  const range=document.createRange()
  range.selectNodeContents(el)
  const boxes=Array.from(range.getClientRects()).filter(rect=>rect.width>0)
  const style=getComputedStyle(el)
  const lineHeight=parseFloat(style.lineHeight)
  const {height}=el.getBoundingClientRect()
  function top(index){
    range.setStart(el.firstChild,index)
    range.setEnd(el.firstChild,index+1)
    return range.getBoundingClientRect().top
  }
  const breaks=Array.from(el.textContent.matchAll(/\n/g),m=>
    top(m.index+1)-top(m.index-1)>lineHeight/2)
  // Overhanging glyphs can increase scrollHeight even when ink is visible.
  const column=el.closest('.story, article').getBoundingClientRect()
  return {text:el.textContent,lines:Math.round(height/lineHeight),
    clipped:boxes.some(b=>b.left<column.left-1||b.right>column.right+1)||
      (style.overflowY!=='visible'&&el.scrollHeight>el.clientHeight+1),
    direction:style.direction,breaks}
}

export async function visit(action,data){
  const $=selector=>document.querySelector(selector)
  // WebKit can round innerWidth down and the document width up at
  // fractional scale. Compare widths from the same layout box.
  const page=document.documentElement
  const overflow=()=>page.scrollWidth>page.clientWidth
  const wait=async ready=>{
    for(let i=0;i<200;i++){
      if(ready())return
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    throw Error('Timed out waiting for '+action+' on '+location.hash)
  }
  const button=text=>[...document.querySelectorAll('#panelBody button')].find(b=>b.textContent===text)
  if(action==='open'){
    await wait(()=>$('main[aria-busy=false] canvas'))
    $('#inside').click()
    await wait(()=>button('Open project'))
    button('Open project').click()
    await wait(()=>$('#panelBody input[type=file]'))
    const picker=$('#panelBody input[type=file]')
    const transfer=new DataTransfer()
    transfer.items.add(new File([data.source],data.name,{type:'application/json'}))
    picker.files=transfer.files
    picker.dispatchEvent(new Event('change'))
    await wait(()=>button('Open 4 slides'))
    button('Open 4 slides').click()
  }else if(action==='read'){
    await wait(()=>$('#heading').textContent===data&&$('main[aria-busy=false]'))
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    if(scrollY!==0)throw Error('Slide opened below the heading on '+location.hash)
    return {width:innerWidth,overflow:overflow(),labels:Array.from(document.querySelectorAll('.reading'),e=>e.textContent)}
  }else if(action==='overflow'){
    const trap=document.createElement('pre')
    trap.textContent='x'.repeat(500)
    document.body.append(trap)
    try{return overflow()}finally{trap.remove()}
  }else if(action==='next'){
    const next=$('#next')
    next.scrollIntoView({block:'nearest',behavior:'instant'})
    await new Promise(requestAnimationFrame)
    const {x,y,width,height}=next.getBoundingClientRect()
    if(!next.contains(document.elementFromPoint(x+width/2,y+height/2)))
      throw Error('Cannot reach Next on '+location.hash)
    const offset=scrollY
    next.click()
    return offset
  }else if(action==='handout'){
    await wait(()=>$('#count').textContent.includes('1 / 4')&&$('main[aria-busy=false]'))
    $('#inside').click()
    await wait(()=>button('Handout'))
    button('Handout').click()
    await wait(()=>$('#handout article:nth-of-type(4)'))
    return Array.from(document.querySelectorAll('#handout canvas'),c=>c.toDataURL().split(',')[1])
  }else if(action==='resources'){
    return performance.getEntriesByType('resource').map(e=>e.name).filter(url=>!url.startsWith('data:'))
  }else throw Error('Unknown action '+action)
  return true
}

export function embeddedFonts(table){
  const faces=table.trim().split('\n').slice(2).map(row=>row.trim().split(/\s+/))
  if(!faces.length||!faces.every(face=>face.at(-5)==='yes'))throw Error('Missing embedded font')
  return [...new Set(faces.map(face=>face[0].replace(/^[A-Z]{6}\+/,'')))]
}
