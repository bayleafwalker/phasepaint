// Test-only instrumentation for the real reader after its digest check.
// Only the fresh browser context running the benchmark sees these changes.
export const stages={
  entry:[['const next=await openEdition','read'],['const target=canvas.cloneNode(false)','transfer'],
    ['draw(view,initial)','draw'],['library?.leave()','commit'],['    runReport=null','end']],
  'pp/media/index':[['const wire=copy(input','snapshot'],['const packaged=tag(wire)','checksums'],
    ['if(identity){','identity'],['const {bytes,first,reopen,descriptor}=await inflate','prepare']],
  'pp/program':[['const {module,instance}=await WebAssembly.instantiate','instantiate'],
    ['const destination=new Uint8Array','copy'],['if(!e.program_index(','index'],
    ['const data=new Uint32Array(e.memory.buffer,base,words)','summary']],
  'pp/core':[['const index=layers?inspect(first)','inspect']]
}
export function instrument(stages){
  const append=Element.prototype.append
  function mark(source,list){
    for(const [anchor,name] of list){
      if(source.split(anchor).length!==2)throw Error('Missing or ambiguous marker '+name)
      source=source.replace(anchor,"performance.mark('pp-"+name+"');"+anchor)
    }
    return source
  }
  Element.prototype.append=function(...nodes){
    for(const node of nodes){
      if(node?.type==='importmap'){
        const map=JSON.parse(node.textContent)
        for(const [key,list] of Object.entries(stages)){
          if(key==='entry')continue
          const url=map.imports[key],offset=url.indexOf(',')+1
          map.imports[key]=url.slice(0,offset)+encodeURIComponent(mark(decodeURIComponent(url.slice(offset)),list))
        }
        node.textContent=JSON.stringify(map)
      }
      if(node?.type==='module')node.textContent=mark(node.textContent,stages.entry)
    }
    return append.apply(this,nodes)
  }
}
export function stageTimes(marks){
  const order=['read','snapshot','checksums','identity','prepare','instantiate','copy','index','summary','inspect','transfer','draw','commit','end']
  // Page-thread patch reconstruction also opens the base before the candidate.
  if(marks[0]?.[0]==='pp-snapshot'&&marks[1]?.[0]==='pp-checksums')marks=marks.slice(4)
  if(order.length!==marks.length||marks.some(([name,t],i)=>name!=='pp-'+order[i]||!Number.isFinite(t)||i&&t<marks[i-1][1]))
    throw Error('Missing or unordered markers '+JSON.stringify(marks))
  return Object.fromEntries(order.slice(0,-1).map((name,i)=>[name+'Ms',marks[i+1][1]-marks[i][1]]))
}
