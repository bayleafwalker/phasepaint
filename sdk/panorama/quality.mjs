// Adapt only the output grid. Authored coordinates and samples stay fixed.
export function outputGrid(width,height,hz,admit=()=>true){
  let level=4,late=0,spare=0,count=0,stable=0
  const size=()=>({
    outputWidth:Math.max(1,Math.round(width*level/4)),
    outputHeight:Math.max(1,Math.round(height*level/4))
  })
  // Check each lattice independently. A smaller output can sample a
  // thin feature missed by a larger one.
  const allowed=[4,3,2].filter(n=>{level=n;return admit(size())})
  if(!allowed.length)throw RangeError('No playback grid fits the work budget')
  let index=0
  level=allowed[index]
  let current=size()
  return {
    get dimensions(){return current},
    observe(elapsed,cost){
      if(elapsed>=1000/hz)late++
      if(index>0&&cost<(1000/hz)*.82*(level/allowed[index-1])**2)spare++
      if(++count<24)return
      stable=late===0&&spare>=20?stable+1:0
      if(late>=6&&index+1<allowed.length)index++
      if(stable>=4&&index>0){index--;stable=0}
      level=allowed[index]
      current=size()
      count=late=spare=0
    }
  }
}
