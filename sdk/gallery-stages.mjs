// Test-only timing probes for modules served by bench-detail-gallery.
// Include scheduling inside awaited reads. Never count that as CPU time.
const stages={
  'media/index.mjs':[
    ['read','const {done,value}=await reader.read()'],
    ['checksum','checksum=crcStep(chunk,checksum)'],
    ['copy','if(dst)dst.set(chunk.subarray(at,at+len),i)'],
    ['sections','const [meta,data]=packaged?await sections(wire,yieldValidation):[null,wire]']
  ],
  'program.mjs':[
    ['instantiate','const {module,instance}=await WebAssembly.instantiate(wasmBytes)'],
    ['index',"if(!e.program_index(base,words,table,129))throw Error('Invalid LFB1 program')"],
    ['summary','const bounds=layers.map(({clock,poses},i)=>{','summary={bounds,prelude:header.slice(0,addresses[1]),programBytes:header.byteLength}']
  ]
}
export function instrument(name,source){
  for(const [key,start,end=start] of stages[name]??[]){
    for(const text of [start,end])if(source.split(text).length!==2)throw Error('Invalid probe '+key)
    const a=source.indexOf(start),b=source.indexOf(end)+end.length
    if(b<=a)throw Error('Reversed probe '+key)
    source=source.slice(0,a)+'const start_'+key+'=performance.now();'+source.slice(a,b)+
      ';if(window.gallery)window.gallery.'+key+'+=performance.now()-start_'+key+';'+source.slice(b)
  }
  return source
}
export function counters(){
  return Object.fromEntries(Object.values(stages).flat().map(([name])=>[name,0]))
}
