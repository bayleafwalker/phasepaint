// This panel edits the archive rectangle list. All geometry and animation
// still come from the same immutable directory used by the viewer.
async function coverageDesk(book,initial,visit,fit,uncovered,compactCoverage){
  const {decodeSection}=await import('pp/media/index')
  const template=await decodeSection(unpack($('readerTemplate').textContent),2*1024*1024)
  const parts=JSON.parse(new TextDecoder().decode(template))
  const shell=new Blob(parts).size
  const encoded=n=>4*Math.ceil(n/3)
  const size=(archive,record)=>shell+encoded(archive)+encoded(record)
  function base64(bytes){
    if(bytes.toBase64)return bytes.toBase64()
    let text=''
    for(let i=0;i<bytes.length;i+=24576)
      text+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
    return text
  }
  const map=$('map'),ctx=map.getContext('2d')
  const world={x:0,y:0,width:book.width,height:book.height}
  map.height=Math.min(800,Math.max(120,Math.round(map.width*world.height/world.width)))
  const sx=map.width/world.width,sy=map.height/world.height
  const fmt=n=>n.toLocaleString('en-US')
  const coords=r=>[r.x,r.y,r.width,r.height].join(', ')
  let shots=initial.slice(),compact=[],undo=[],redo=[],gaps=[],current,report,drag,preview
  const menu=$('shots'),cap=$('byteCap')
  cap.value=String(8388608+2064)
  function paint(outline){
    ctx.fillStyle='#0b1216'
    ctx.fillRect(0,0,map.width,map.height)
    if(preview)ctx.drawImage(preview,0,0,map.width,map.height)
    function box(r,fill,edge){
      const xy=[r.x*sx,r.y*sy,Math.max(1,r.width*sx),Math.max(1,r.height*sy)]
      if(fill){ctx.fillStyle=fill;ctx.fillRect(...xy)}
      if(edge){ctx.strokeStyle=edge;ctx.lineWidth=3;ctx.strokeRect(...xy)}
    }
    for(const r of book.coverage??[world])box(r,'#b7c8db21','#809baf')
    for(const r of shots)box(r,'#6ada9a50','#68dea5')
    for(const r of gaps)box(r,'#ffb340a0')
    if(shots[menu.selectedIndex])box(shots[menu.selectedIndex],null,'#7aeaff')
    box(current,null,'#fff')
    if(outline)box(outline,'#fffffe22','#ffda7c')
  }
  function update(){
    if(!current)return
    const index=menu.selectedIndex
    const delta=rects=>book.planArchive(rects).bytes-(report?.bytes??0)
    const signed=n=>(n>0?'+':'')+fmt(n)+' B'
    const append=shots.length<128&&gaps.length>0
    const repair=append&&shots.length+gaps.length<=128
    $('simplify').disabled=compact.length===shots.length
    $('include').disabled=!append
    $('repair').disabled=!repair
    $('gapView').disabled=!gaps.length
    $('undoPlan').disabled=!undo.length
    $('redoPlan').disabled=!redo.length
    for(const id of ['shots','visitShot','replaceShot','removeShot','clearShots'])$(id).disabled=index<0
    const changes=[]
    if(append)changes.push('Add shot '+signed(delta([...shots,current])))
    if(repair)changes.push('Cover gaps '+signed(delta([...shots,...gaps])))
    if(compact.length<shots.length)changes.push('Simplify '+signed(delta(compact)))
    if(index>=0){
      changes.push('Replace '+signed(delta(shots.with(index,current))))
      changes.push('Remove '+signed(shots.length===1?-report.bytes:-report.costs[index].exclusiveBytes))
    }
    const limit=cap.valueAsNumber,ok=Number.isSafeInteger(limit)&&limit>0
    $('exportPlan').disabled=!report||!ok||report.bytes>limit
    const amount=n=>fmt(n)+' B'
    $('totalBytes').textContent=report?amount(report.bytes)+' · '+report.pages+' pages':'No shots'
    const record=scene.save(q).length,htmlLimit=$('readerCap').valueAsNumber
    const total=size(report?.bytes??0,record)
    const issue=!report||gaps.length?'Cover the current view to export HTML.':
      !Number.isSafeInteger(htmlLimit)||htmlLimit<1?'Set an HTML byte limit.':
      total>htmlLimit?amount(total-htmlLimit)+' over the HTML limit.':
      $('exportPlan').disabled?'Check the archive limit.':''
    $('exportReader').disabled=!!issue
    $('delivery').textContent=(report&&!gaps.length?amount(total)+' total · '+amount(shell)+' player · '+
      amount(report.bytes)+' archive · '+amount(record)+' view · '+
      amount(total-shell-report.bytes-record)+' base64 overhead. ':'')+issue
    $('sharedBytes').textContent=amount(report?.sharedBytes??0)
    $('mirrorBytes').textContent=amount(report?.reflectionBytes??0)
    const balance=limit-(report?.bytes??0)
    $('balance').textContent=ok?amount(Math.abs(balance))+(balance<0?' over':' left'):'Set a byte limit'
    $('balance').classList.toggle('over',!ok||balance<0)
    $('cost').textContent=changes.join('  ·  ')
    const pixels=gaps.reduce((n,r)=>n+r.width*r.height,0)
    $('gaps').textContent=gaps.length?fmt(pixels)+' missing world pixels in '+gaps.length+
      (gaps.length===1?' rectangle':' rectangles')+'. First gap ('+coords(gaps[0])+').':'This shot is fully covered.'
    paint()
  }
  function refresh(){
    gaps=uncovered(shots,current)
    $('planMessage').textContent=''
    update()
  }
  function install(next,index){
    const summary=next.length?book.planArchive(next):null
    shots=next
    compact=compactCoverage(next)
    report=summary
    menu.replaceChildren(...shots.map((r,i)=>new Option((i+1)+' · '+coords(r),String(i))))
    menu.selectedIndex=Math.min(index,shots.length-1)
    refresh()
  }
  function snapshot(){return [shots,menu.selectedIndex]}
  function change(next,index=next.length-1){
    const old=snapshot()
    undo.push(old)
    if(undo.length>128)undo.shift()
    redo=[]
    install(next,index)
  }
  const jump=viewport=>visit({...q,...fit(viewport)})
  $('include').onclick=()=>change([...shots,current])
  $('repair').onclick=()=>change([...shots,...gaps])
  $('gapView').onclick=()=>jump(gaps[0])
  $('undoPlan').onclick=()=>{redo.push(snapshot());install(...undo.pop())}
  $('redoPlan').onclick=()=>{undo.push(snapshot());install(...redo.pop())}
  $('visitShot').onclick=()=>jump(shots[menu.selectedIndex])
  $('replaceShot').onclick=()=>change(shots.with(menu.selectedIndex,current),menu.selectedIndex)
  $('removeShot').onclick=()=>change(shots.toSpliced(menu.selectedIndex,1),menu.selectedIndex)
  $('simplify').onclick=()=>change(compact,0)
  $('clearShots').onclick=()=>change([])
  menu.onchange=cap.oninput=$('readerCap').oninput=update
  $('exportReader').onclick=async()=>{
    freeze()
    update()
    if($('exportReader').disabled)return
    lock(true)
    try{
      const record=scene.save(q),expected=size(report.bytes,record.length)
      const data=await book.archive(shots,{maxBytes:cap.valueAsNumber})
      const html=new Blob([parts[0],base64(data),parts[1],base64(record),parts[2]],{type:'text/html;charset=utf-8'})
      if(data.length!==report.bytes||html.size!==expected)throw Error('Reader differs from estimate')
      download(html,'selection.html')
      $('planMessage').textContent='Saved offline HTML · '+fmt(html.size)+' bytes.'
    }catch(error){$('planMessage').textContent=error.message}
    finally{lock(false)}
  }
  $('exportPlan').onclick=async()=>{
    lock(true)
    try{
      const data=await book.archive(shots,{maxBytes:cap.valueAsNumber})
      if(data.length!==report.bytes)throw Error('Archive differs from estimate')
      download(data,'selection.ps')
      $('planMessage').textContent='Exported '+fmt(data.length)+' bytes.'
    }catch(error){$('planMessage').textContent=error.message}
    finally{lock(false)}
  }
  function point(e){
    const r=map.getBoundingClientRect()
    const axis=(v,n)=>Math.max(0,Math.min(n,Math.round(v*n)))
    return {x:axis((e.clientX-r.left)/r.width,world.width),y:axis((e.clientY-r.top)/r.height,world.height)}
  }
  function selection(e){
    const p=point(e)
    return {x:Math.min(drag.x,p.x),y:Math.min(drag.y,p.y),width:Math.abs(drag.x-p.x),height:Math.abs(drag.y-p.y)}
  }
  map.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||$('planning').disabled)return
    map.setPointerCapture(e.pointerId)
    drag={...point(e),id:e.pointerId}
  }
  map.onpointermove=e=>{if(drag?.id===e.pointerId)paint(selection(e))}
  map.onlostpointercapture=()=>{drag=null;paint()}
  map.onpointerup=e=>{
    if(drag?.id!==e.pointerId||$('planning').disabled)return
    const region=selection(e)
    if(region.width&&region.height)jump(region)
  }
  return function sync(active){
    $('planner').hidden=!active
    if(!active)return
    current={...q.viewport}
    if(!preview&&coords(current)===coords(world)){
      preview=document.createElement('canvas')
      preview.width=map.width;preview.height=map.height
      preview.getContext('2d').drawImage(canvas,0,0,map.width,map.height)
    }
    if(!menu.length&&shots.length)install(shots,0)
    else refresh()
  }
}
