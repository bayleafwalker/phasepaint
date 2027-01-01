import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {render} from '../../../experiments/living/render.mjs'
import {ferry} from '../../../experiments/living/ferry/scene.mjs'
import {harbour} from '../post/scene.mjs'
import {painting} from '../letter/scene.mjs'
import record from '../letter/letter-357.json' with {type:'json'}

// Runs in an actual document via either browser's automation protocol.
async function layout(negative=false){
  const wait=async ready=>{
    for(let i=0;i<180;i++){
      if(ready())return
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    throw Error('Timed out visiting '+location.hash+': '+document.body.innerText.slice(0,200))
  }
  const $=s=>document.querySelector(s)
  const slides=JSON.parse($('#book').textContent).slides
  await document.fonts.ready
  const views=[]
  for(const s of (negative?slides.slice(0,1):slides)){
    location.hash=s.id
    await wait(()=>$('#heading').textContent===s.title&&$('main').getAttribute('aria-busy')==='false')
    await new Promise(requestAnimationFrame)
    if(negative)$('#body').hidden=true
    const box=e=>e.getBoundingClientRect()
    const heading=box($('#heading')),body=box($('#body')),picture=box($('canvas'))
    const page=document.documentElement
    const issue=[]
    const range=document.createRange()
    range.selectNodeContents($('#body'))
    const lines=Array.from(range.getClientRects())
    const bodyWidth=lines.reduce((max,r)=>Math.max(max,r.right-body.left),0)
    if(!lines.length||!body.width||bodyWidth>body.width+1||lines.at(-1).bottom>body.bottom+1)issue.push('body')
    if(!heading.width||heading.bottom>body.top+1)issue.push('title')
    if(Math.abs(picture.width-picture.height*2)>2||!picture.height)issue.push('aspect')
    if(page.scrollWidth>page.clientWidth+1)issue.push('width')
    const visible=[...document.querySelectorAll('header a,header button,figcaption a,#actions button,input[type=range],nav button')].map(box).filter(r=>r.width>0)
    for(const [i,a] of visible.entries()){
      if(a.left< -1||a.right>page.clientWidth+1)issue.push('outside')
      const overlap=({left,right,top,bottom})=>Math.min(a.right,right)-Math.max(a.left,left)>1&&Math.min(a.bottom,bottom)-Math.max(a.top,top)>1
      if(visible.slice(i+1).some(overlap))issue.push('overlap')
    }
    if(negative)$('#body').hidden=false
    views.push([s.id,lines.length,Math.round(bodyWidth),Math.max(0,page.scrollHeight-page.clientHeight),issue])
  }
  return {viewport:[innerWidth,innerHeight],font:getComputedStyle($('#body')).fontSize,views}
}

// Poll semantic landmarks rather than assume that a timer hit a pose.
async function observe(action,payload){
  const $=s=>document.querySelector(s)
  const wait=async ready=>{
    for(let i=0;i<200;i++){
      if(ready())return
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    throw Error('Timed out '+action+' '+location.hash+' '+document.body.innerText.slice(0,320))
  }
  const canvas=$('canvas'),ctx=canvas.getContext('2d')
  const rgba=(...bounds)=>ctx.getImageData(...bounds).data
  function encode(bytes){
    let binary=''
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
    return btoa(binary)
  }
  const picture=()=>encode(rgba(0,0,canvas.width,canvas.height))
  const ready=id=>!canvas.hidden&&canvas.dataset.work===id&&$('main').getAttribute('aria-busy')==='false'
  const sample=()=>+$('input[type=range]').value
  const label=()=>$('.reading').textContent
  const seek=n=>{
    const slider=$('input[type=range]')
    slider.value=n
    slider.dispatchEvent(new Event('input',{bubbles:true}))
  }
  const lamp=()=>rgba(207,23,15,6).join(',')
  const rack=()=>Array.from({length:60},(_,i)=>rgba(19+i%10*9,38+Math.floor(i/10)*9,1,1)[0]===255).filter(Boolean).length
  if(action==='origin'){
    await wait(()=>ready('sorter')&&$('#painting')?.href)
    return $('#painting').href
  }
  if(action==='replay'){
    await wait(()=>ready('sorter'))
    const frozen=picture()
    if(!$('#replay'))throw Error('The saved drawing cannot be replayed')
    $('#replay').click()
    await wait(()=>picture()!==frozen)
    const back=$('#return').href
    return {frozen,back}
  }
  if(action==='run'){
    await wait(()=>ready('ferry'))
    const engineLoads=performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.wasm')).length
    if($('#pause').classList.contains('paused'))$('#pause').click()
    const start=picture()
    await wait(()=>start!==picture()&&sample()>0)
    $('.drive').click()
    const held=sample()
    const surface=()=>rgba(99,68,22,10).join(',')
    const water=surface()
    await wait(()=>water!==surface())
    const stayed=sample()===held
    seek(288)
    const glint=surface()
    await wait(()=>glint!==surface())
    const bow=Array.from(rgba(105,52,1,1))
    location.hash='post'
    await wait(()=>ready('station'))
    const before=[rack(),sample(),label()],light=lamp()
    await wait(()=>light!==lamp())
    const after=[rack(),sample(),label()]
    seek(101)
    const drain=rack()
    seek(100)
    $('#next').click()
    await wait(()=>ready('sorter')&&sample()===20)
    const fork=picture()
    $('.drive').click()
    await wait(()=>sample()===31)
    const outcome=picture()
    $('#next').click()
    await wait(()=>ready('sorter')&&document.querySelectorAll('input[type=range]').length===2)
    seek(20)
    const separate=picture()
    $('#prev').click()
    await wait(()=>ready('sorter')&&document.querySelectorAll('input[type=range]').length===1)
    $('#prev').click()
    await wait(()=>ready('station'))
    return {engineLoads,stayed,bow,before,after,drain,fork,outcome,separate,restored:[sample(),rack()]}
  }
  if(action==='reopenProject'){
    await wait(()=>ready('station'))
    $('#inside').click()
    const buttons=()=>[...document.querySelectorAll('#panelBody button')]
    buttons().find(b=>b.textContent==='Open project').click()
    await wait(()=>$('#panelBody input[type=file]'))
    const picker=$('#panelBody input[type=file]')
    const transfer=new DataTransfer()
    transfer.items.add(new File([payload],'Example.phasepaint.json',{type:'application/json'}))
    picker.files=transfer.files
    picker.dispatchEvent(new Event('change'))
    await wait(()=>buttons().some(b=>b.textContent==='Open 7 slides'))
    buttons().find(b=>b.textContent==='Open 7 slides').click()
    await wait(()=>ready('ferry'))
    location.hash='post'
    await wait(()=>ready('station'))
    return {heading:$('#heading').textContent,body:$('#body').textContent,count:rack(),saved:picture(),
      dependencies:performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length}
  }
  if(['capture','edit','editor','project'].includes(action)){
    await wait(()=>ready('station'))
    if(action==='edit'&&$('#pause').classList.contains('paused'))$('#pause').click()
    // Read exactly the URL handed to the clipboard, without touching a real clipboard.
    let copied
    if(action!=='project'){
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:s=>{copied=s}}})
      $('#share').click()
      await wait(()=>copied)
      delete navigator.clipboard
    }
    const saved=picture()
    const original=HTMLAnchorElement.prototype.click,create=URL.createObjectURL
    const blobs=new Map()
    URL.createObjectURL=blob=>{
      const url=create.call(URL,blob)
      blobs.set(url,blob)
      return url
    }
    let download
    HTMLAnchorElement.prototype.click=function(){
      if(this.download&&this.href.startsWith('blob:'))download=this.href
      else original.call(this)
    }
    try{
      $('#inside').click()
      const click=label=>[...$('#panelBody').querySelectorAll('button')].find(b=>label.test(b.textContent)).click()
      if(action==='editor'){
        click(/Get offline editor/i)
      }else if(action==='project'){
        click(/Make a copy/i)
        await wait(()=>$('#panelBody textarea'))
        $('#panelBody summary').click()
        click(/Try one attempt/i)
        await wait(()=>$('#panelBody summary').textContent.includes('0 at 10 s'))
        $('#panelBody input:not([type])').value=payload.slice(0,80)
        $('#panelBody textarea').value=payload
        click(/Save project/i)
      }else if(action==='edit'){
        click(/Make a copy/i)
        await wait(()=>$('#panelBody textarea'))
        $('#panelBody textarea').value='Satama · ساعي البريد · 郵便局 · <3'
        click(/Offline HTML/i)
      }else click(/Save offline/i)
      await wait(()=>download)
      return {copied,saved,html:await blobs.get(download).text(),
        dependencies:performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length}
    }finally{HTMLAnchorElement.prototype.click=original;URL.createObjectURL=create}
  }
  if(action==='offline'){
    await wait(()=>ready('station'))
    const saved=picture(),count=rack()
    location.hash='ferry/p0.0h.0h.0h'
    await wait(()=>ready('ferry'))
    const ferry=picture()
    location.hash='split/p0.20h.20h'
    await wait(()=>ready('sorter'))
    const fork=picture()
    const dependencies=performance.getEntriesByType('resource').map(e=>e.name).filter(url=>!url.startsWith('data:'))
    return {saved,count,ferry,fork,dependencies}
  }
  if(action==='caption'){
    await wait(()=>ready('station'))
    const vector=JSON.parse($('#book').textContent).slides.find(s=>s.id==='post').vector
    if($('#pause').classList.contains('paused'))$('#pause').click()
    const light=lamp()
    await wait(()=>light!==lamp())
    await document.fonts.ready
    const range=document.createRange()
    range.selectNodeContents($('#body'))
    const widths=[...range.getClientRects()].map(r=>Math.round(r.width))
    return {text:$('#body').textContent,count:rack(),widths,playing:vector.map(t=>t[1]),
      dependencies:performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('data:')).length}
  }
  if(action==='handout'){
    $('#inside').click()
    ;[...$('#panelBody').querySelectorAll('button')].find(b=>/Handout/i.test(b.textContent)).click()
    await wait(()=>$('#handout article'))
    await document.fonts.ready
    return [...document.querySelectorAll('#handout article')].map(a=>{
      const art=a.querySelector('canvas')
      const {width,height}=art
      const pixels=art.getContext('2d').getImageData(0,0,width,height).data
      return [a.querySelector('h2').textContent,width,height,encode(pixels.filter((_,i)=>i%4!==3))]
    })
  }
  if(action==='short'){
    location.hash='post'
    await wait(()=>ready('station'))
    scrollTo(0,document.documentElement.scrollHeight)
    await new Promise(requestAnimationFrame)
    const before=scrollY
    $('#next').click()
    await wait(()=>ready('sorter'))
    await new Promise(requestAnimationFrame)
    return [before,scrollY]
  }
  await wait(()=>ready('station'))
  return picture()
}

const still=[0,1]
const reference=(scene,t)=>Buffer.from(render(scene,t)).toString('base64')
const post=reference(harbour(),{mail:[57,61],lamp:still,water:still})
const boat=reference(ferry(),{crossing:still,current:still,wind:still})
const sorter=painting(record).scene
const sorting=n=>reference(sorter,{early:[n,32],late:[n,32]})
const pixels=(actual,expected,name)=>assert.ok(actual===expected,name+' differs from the editable scene')

async function proof(print,dir,handout,longText){
  for(const [name,width,height,bg] of [['A4',21,29.7,true],['letter',21.59,27.94,false]]){
    const pdf=join(process.env.PP_STAGE_PROOFS,(longText?'dense-':'')+name+'.pdf')
    await writeFile(pdf,await print({width,height},bg),{flag:'wx'})
    const pages=execFileSync('pdftotext',['-layout',pdf,'-'],{encoding:'utf8'}).split('\f').filter(p=>p.trim())
    assert.equal(pages.length,handout.length,name+' page count')
    if(longText){
      const text=pages[3].replace(/\s+/gu,'')
      assert.ok(text.includes(longText.slice(0,80)+longText),name+' missing long text')
      assert.ok(text.includes('TheLastCollection'),name+' missing credit')
    }else assert.match(pages[3],/Satama.*ساعي البريد.*郵便局.*<3/u)
    const prefix=join(dir,name)
    execFileSync('pdfimages',[pdf,prefix])
    for(const [i,[title,w,h,image]] of handout.entries()){
      assert.ok(pages[i].replace(/\s+/g,'').includes(title.replace(/\s+/g,'')),name+' missing '+title)
      const ppm=await readFile(prefix+'-'+String(i).padStart(3,'0')+'.ppm')
      const expected=Buffer.concat([Buffer.from('P6\n'+w+' '+h+'\n255\n'),Buffer.from(image,'base64')])
      assert.ok(ppm.equals(expected),name+' printed pixels differ for '+title)
    }
  }
}

export async function exercise({go,size,evaluate,print},root,dir,save){
  const inspect=(action,payload)=>evaluate('('+observe+')('+JSON.stringify(action)+','+JSON.stringify(payload)+')')
  await size(1280,800)
  await go(root+'#ferry')
  const report=await inspect('run')
  assert.equal(report.engineLoads,1,'cold engine requests')
  assert.equal(report.stayed,true)
  assert.deepEqual(report.bow,[255,242,172,255])
  assert.deepEqual(report.before.slice(0,2),[57,100])
  assert.match(report.before[2],/57 waiting/)
  assert.deepEqual(report.before,report.after)
  assert.equal(report.drain,49)
  assert.deepEqual(report.restored,[100,57])
  pixels(report.fork,sorting(20),'letter held')
  pixels(report.outcome,sorting(31),'letter delivered and set aside')
  pixels(report.separate,reference(sorter,{early:[20,32],late:[31,32]}),'separately held upper letter')
  assert.throws(()=>pixels(report.fork,sorting(31),'frozen'),/frozen differs/)
  await go(root+'?capture#post/p0.100h.0h.0h')
  const {copied,saved,html}=await inspect('capture')
  pixels(saved,post,'saved view')
  assert.ok(copied.startsWith(root))
  await go('about:blank')
  await go(copied)
  pixels(await inspect('reopen'),post,'cold shared view')
  await go(root+'painting/#station/p0.100h.0h.0h')
  pixels(await inspect('reopen'),post,'standalone painting')
  await go(root+'#tick')
  await go(await inspect('origin'))
  const {frozen,back}=await inspect('replay')
  pixels(frozen,sorting(31),'held final diagram')
  assert.ok(new URL(back).hash.startsWith('#tick/'),'return to the originating slide')
  await go(await save(html))
  const offline=await inspect('offline')
  assert.deepEqual(offline.dependencies,[])
  assert.equal(offline.count,57)
  pixels(offline.saved,post,'local post')
  pixels(offline.ferry,boat,'local ferry')
  pixels(offline.fork,sorting(20),'local fork')
  await go(root+'?edit#post/0.100h.0.0h')
  const edited=await inspect('edit')
  await go(await save(edited.html,'edited')+'#post')
  const {widths,...caption}=await inspect('caption')
  assert.deepEqual(caption,{text:'Satama · ساعي البريد · 郵便局 · <3',count:57,playing:[false,true,false],dependencies:0})
  assert.ok(widths.length&&widths.some(w=>w>0))
  const handout=await inspect('handout')
  assert.deepEqual(handout.map(([,w,h])=>[w,h]),[[160,80],[92,46],[160,80],[256,128],[160,80],[160,80],[160,80]])
  if(print&&process.env.PP_STAGE_PROOFS)await proof(print,dir,handout)
  const result={engineLoads:report.engineLoads,held:report.before,firstDrain:report.drain,
    copyBytes:Buffer.byteLength(html),mixedTextRuns:widths,layouts:[]}
  await go(root+'?studio#post/p0.100h.0h.0h')
  const editor=await inspect('editor')
  const localEditor=await save(editor.html,'offline-editor')
  await go(localEditor)
  const longText='郵便局の明かりが水面を照らし、手紙を待つ人が岸辺に立つ。'.repeat(18).slice(0,420)
  const project=await inspect('project',longText)
  assert.equal(project.dependencies,0,'offline editing requested a sidecar')
  assert.equal(JSON.parse(project.html).slides[3].waiting[100],0)
  await go('about:blank')
  await go(localEditor)
  const revised=await inspect('reopenProject',project.html)
  assert.deepEqual([revised.heading,revised.body,revised.count,revised.dependencies],[longText.slice(0,80),longText,0,0])
  pixels(revised.saved,reference(harbour(),{mail:[0,61],lamp:still,water:still}),'edited recording')
  const dense=await inspect('handout')
  if(print&&process.env.PP_STAGE_PROOFS)await proof(print,dir,dense,longText)
  result.editorBytes=Buffer.byteLength(editor.html)
  result.projectBytes=Buffer.byteLength(project.html)
  await go(root+'#post')
  const control=await evaluate('('+layout+')(true)')
  assert.ok(control.views[0][4].includes('body'),'missing text must fail layout')
  for(const [width,height] of [[1280,800],[390,844],[768,360],[320,568],[1024,600],[820,1180]]){
    await size(width,height)
    const view=await evaluate('('+layout+')()')
    for(const [id,,,,issue] of view.views)assert.deepEqual(issue,[],id+' '+view.viewport.join('×')+' '+issue.join())
    if(height===568){
      const [before,after]=await inspect('short')
      assert.equal(after,0,'after scrolling '+before+' at '+view.viewport.join('×'))
    }
    result.layouts.push({viewport:view.viewport,font:view.font,lines:view.views.map(v=>v[1]),scroll:Math.max(...view.views.map(v=>v[3]))})
  }
  return result
}
