// Only search members compiled from one PI01 source. A title, shared
// clock names or matching world dimensions do not establish provenance.
export function contains(c,v){
  return !!c&&!!v&&[v.x,v.y,v.width,v.height].every(Number.isSafeInteger)&&
    v.width>0&&v.height>0&&v.x>=c.x&&v.y>=c.y&&
    v.width<=c.width-(v.x-c.x)&&v.height<=c.height-(v.y-c.y)
}

export function covering(cuts,viewport,current){
  const found=[]
  for(const [index,{coverage,bytes}] of cuts.entries()){
    if(contains(coverage,viewport))found.push({index,bytes})
  }
  return found.sort((a,b)=>Number(b.index===current)-Number(a.index===current)||
    a.bytes-b.bytes||a.index-b.index).map(item=>item.index)
}

export function missingView(){
  return Object.assign(RangeError('This view is outside the available offline regions.'),{code:'PP_NO_COVERAGE'})
}
