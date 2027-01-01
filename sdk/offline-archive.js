// A saved camera names the exact PN01 reconstructed for that rectangle.
// Rebuild its dependencies before allowing the ordinary PR01 check to run.
async function openArchive(){
  const {openRegions}=await import('pp/panorama/regions')
  const {coversUnion,missingView,uncovered,compactCoverage}=await import('pp/panorama/coverage')
  const {delivery,textContent}=$('archive')
  const bytes=delivery?new Uint8Array(await delivery.file.arrayBuffer()):unpack(textContent)
  const book=await openRegions({length:bytes.length,read:(at,n)=>bytes.subarray(at,at+n)},{maxCacheBytes:0})
  const menu=$('regions')
  const areas=book.coverage??[{x:0,y:0,width:book.width,height:book.height}]
  let current=null
  for(const [i,v] of areas.entries())
    menu.add(new Option((i+1)+' · '+v.x+', '+v.y+' · '+v.width+' × '+v.height,String(i)))
  function fit(viewport){
    const {width:w,height:h}=viewport
    const scale=Math.min(1,1280/w,720/h)
    return {viewport,outputWidth:Math.max(1,Math.round(w*scale)),outputHeight:Math.max(1,Math.round(h*scale))}
  }
  async function visit(request,record){
    lock(true)
    try{
      const cut=await book.region(request)
      const member=areas.findIndex(v=>Object.keys(v).every(k=>v[k]===request.viewport[k]))
      const move=current!==null&&!record?request:null
      return await load(null,new Blob([cut.media]),record??cut.record,member,move)
    }catch(error){$('error').textContent=error.message}
    finally{menu.selectedIndex=current??-1;lock(false)}
  }
  const sync=$('readerTemplate')?await coverageDesk(book,book.coverage??[],visit,fit,uncovered,compactCoverage):()=>{}
  library={
    syncPlan:()=>sync(current!==null),
    active:()=>current!==null,
    leave(){},
    enter(index){current=index;menu.selectedIndex=index??-1},
    route(request){
      if(current===null)return false
      if(!coversUnion(areas,request.viewport))throw missingView()
      if(Object.keys(q.viewport).every(k=>request.viewport[k]===q.viewport[k]))return false
      void visit(request)
      return true
    },
    async restore(file){
      lock(true)
      try{
        if(file.size<48||file.size>3632)throw Error('Invalid PR01 size')
        const buffer=await file.arrayBuffer(),v=new DataView(buffer)
        // These are only hints for selecting pages. load verifies the
        // complete record including its identity before the first draw.
        const viewport={x:v.getUint32(20,true),y:v.getUint32(24,true),
          width:v.getUint32(28,true),height:v.getUint32(32,true)}
        return await visit({viewport,outputWidth:1,outputHeight:1},new Uint8Array(buffer))
      }catch(error){$('error').textContent=error.message}
      finally{$('view').value='';lock(false)}
    }
  }
  const go=i=>visit({...(current!==null?q:{sample:0n}),...fit(areas[i])})
  menu.onchange=()=>go(menu.selectedIndex)
  $('fit').onclick=()=>current===null?apply({...q,...overview()}):go(Math.max(0,current))
  $('saveArchive').onclick=()=>download(bytes,book.coverage?'painting.ps':'painting.pi')
  if(delivery?.view)return library.restore(new Blob([delivery.view]))
  const start=$('opening').textContent
  if(start&&start.length<=4844){
    try{if(await library.restore(new Blob([unpack(start)])))return}catch{}
  }
  for(let i=0;i<areas.length;i++)if(await go(i)){
    if(start)$('error').textContent='Saved opening view unavailable. Showing the first readable region.'
    return
  }
  $('error').textContent='No readable region remains.'
}
try{await openArchive()}catch(error){$('error').textContent=error.message}
