const $=id=>document.getElementById(id)
const now=()=>Math.round(performance.now()*10)/10
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const trace=[],passes=[]
let reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const saveData=!!navigator.connection?.saveData
let stage='preparing',holdMs
function record(kind,extra={}){
  trace.push({kind,stage,ms:now(),...extra})
}
function mark(name,text){
  stage=name
  document.body.dataset.stage=name
  $('status').textContent=text
  record('stage')
}
document.addEventListener('visibilitychange',()=>record('visibility',{hidden:document.hidden}))
for(const type of ['pagehide','pageshow','freeze','resume'])
  window.addEventListener(type,e=>record(type,{persisted:e.persisted}),true)

const prints=['after-the-rain','the-cobalt-hour'].map((slug,i)=>{
  const box=document.createElement('figure')
  const title=i?'The Cobalt Hour':'After the Rain'
  box.className='reading-print'
  box.dataset.print=slug
  box.dataset.title=title
  box.innerHTML='<a><img width="960" height="540" loading="lazy" alt=""><canvas hidden width="960" height="540"></canvas></a><button type="button" hidden>Play</button>'
  const canvas=box.querySelector('canvas'),button=box.querySelector('button')
  box.querySelector('img').src=slug+'/poster.webp'
  document.querySelector('main').append(box)
  const print={box,slug,title,canvas,button,visible:false,frames:[]}
  new MutationObserver(()=>{
    const sample=Number(canvas.dataset.sample)
    if(!Number.isInteger(sample)||sample<0||sample>=3600||sample%2)throw Error('Unexpected reader sample')
    print.frames.push([now(),sample])
    record('write',{ms:print.frames.at(-1)[0],slug,sample,hidden:document.hidden,visible:print.visible})
  }).observe(canvas,{attributes:true,attributeFilter:['data-sample']})
  new IntersectionObserver(([entry])=>{
    print.visible=entry.isIntersecting
    record('intersection',{slug,visible:print.visible})
  }).observe(box)
  return print
})

function check(ok,msg){if(!ok)throw Error(msg)}
async function until(test,message){
  const deadline=now()+30000
  while(!test()){
    check(now()<deadline,message)
    await wait(25)
  }
}
async function slide(target,duration){
  const start=scrollY,begin=performance.now()
  await new Promise(resolve=>{
    function step(t){
      const f=Math.max(0,Math.min(1,(t-begin)/duration))
      scrollTo(0,start+f*(target-start))
      if(f===1)resolve()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}
async function still(p,kind){
  const n=p.frames.length
  await wait(450)
  check(n===p.frames.length,kind+' kept drawing '+p.slug)
  record(kind,{slug:p.slug})
}
async function suspend(p){
  mark('hide-'+p.slug,'Switch apps for at least 3 seconds, then return · '+p.title)
  const hidden=await new Promise(resolve=>{
    function onChange(){
      if(!document.hidden)return
      document.removeEventListener('visibilitychange',onChange)
      resolve({at:now(),wall:Date.now(),frames:p.frames.length})
    }
    document.addEventListener('visibilitychange',onChange)
  })
  if(document.hidden)await new Promise(resolve=>{
    function onChange(){
      if(document.hidden)return
      document.removeEventListener('visibilitychange',onChange)
      resolve()
    }
    document.addEventListener('visibilitychange',onChange)
  })
  const back=now(),elapsed=Date.now()-hidden.wall
  check(elapsed>=3000,'Tab hidden less than three seconds')
  check(p.frames.length===hidden.frames,'Canvas writes continued while hidden')
  mark('resume-'+p.slug,'Measuring the return · '+p.title)
  await until(()=>p.frames.length>hidden.frames,'Did not resume')
  record('resume-check',{slug:p.slug,hiddenMs:elapsed,resumeMs:p.frames[hidden.frames][0]-back})
}
async function visit(p,cold){
  const kind=cold?'cold':'warm'
  mark(kind+'-'+p.slug,(cold?'First visit':'Returning')+' · '+p.title)
  const start=p.frames.length
  const centre=p.box.offsetTop-(innerHeight-p.box.offsetHeight)/2
  const moving=slide(centre,2200)
  await until(()=>p.visible,'Painting never entered viewport')
  const entered=trace.findLast(e=>e.slug===p.slug&&e.kind==='intersection').ms
  let begin=entered
  if(cold&&(reduce||saveData)){
    await still(p,'preference')
    check(!p.frames.length&&p.button.textContent==='Play','Motion preference ignored')
    begin=now()
    p.button.click()
  }
  await until(()=>p.frames.length>=start+2,'Painting did not move')
  await moving
  record('hold-start',{slug:p.slug,wallMs:Date.now()})
  await wait(holdMs)
  record('hold-end',{slug:p.slug,wallMs:Date.now()})
  const frames=p.frames.slice(start)
  const gaps=frames.slice(1).map(([time],i)=>time-frames[i][0])
  const skipped=frames.slice(1).reduce((n,[,sample],i)=>n+Math.max(0,(sample-frames[i][1]+3600)%3600/2-1),0)
  passes.push({slug:p.slug,kind,entered,begin,firstWriteMs:frames[0][0]-begin,
    firstMotionMs:frames[1][0]-begin,count:frames.length,skipped,
    writesPerSec:1000*gaps.length/(frames.at(-1)[0]-frames[0][0]),largestGapMs:Math.max(...gaps)})
  if(cold){
    p.button.click()
    await still(p,'manual-pause')
    p.button.click()
    const n=p.frames.length
    await until(()=>p.frames.length>n,'Did not restart')
    await suspend(p)
  }
  mark('leave-'+p.slug,'Scrolling past · '+p.title)
  await slide(p.box.offsetTop+p.box.offsetHeight+innerHeight*.16,2000)
  await until(()=>!p.visible,'Painting still visible')
  await still(p,'out-of-view')
}
async function receipts(){
  const response=await fetch('receipts')
  check(response.ok,'Receipt request failed')
  return response.json()
}
async function run(){
  reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  $('start').disabled=$('duration').disabled=true
  holdMs=Number($('duration').value)
  check(!document.hidden,'Keep the reading page visible')
  record('start')
  for(const p of prints)await visit(p,true)
  const cold=await receipts()
  for(const p of prints){
    const files=cold.filter(r=>r.path.startsWith(p.slug+'/reading/'))
    check(files.length===(p===prints[0]?10:9)&&new Set(files.map(r=>r.path)).size===files.length,'Incomplete or repeated initial fetch')
  }
  check(cold.every(r=>r.finished&&!r.blocked),'Unfinished initial request')
  mark('rewind','Returning to the beginning')
  scrollTo(0,0)
  await wait(450)
  for(const p of prints)await visit(p,false)
  const network=await receipts()
  check(network.length===cold.length,'Unexpected repeat network request')
  check(!trace.some(e=>e.kind==='write'&&e.hidden),'Hidden frame write')
  const report={version:'PT01-reading/1',date:new Date().toISOString(),agent:navigator.userAgent,
    holdMs,timeOrigin:performance.timeOrigin,coldCount:cold.length,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,reduce,saveData,
    navigation:performance.getEntriesByType('navigation')[0]?.toJSON(),
    entries:performance.getEntriesByType('resource').map(e=>e.toJSON()),passes,network,trace}
  window.readingReport=report
  $('save').href=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}))
  $('save').hidden=false
  $('details').textContent=passes.map(p=>p.kind+' '+p.slug+' · '+Math.round(p.firstWriteMs)+' ms to first write').join(' / ')
  mark('done','Recording complete · no additional painting requests on the return')
  $('result').scrollIntoView()
}
function fail(e){
  mark('failed',e.message)
  $('details').textContent=e.stack
  $('result').scrollIntoView()
}
try{
  await import('./uhd/reading.mjs')
  check(prints.every(p=>!p.button.hidden),'Reading worker unavailable')
  $('start').onclick=()=>run().catch(fail)
  $('start').disabled=false
  mark('ready','Two prints · ready to measure')
}catch(e){fail(e)}
