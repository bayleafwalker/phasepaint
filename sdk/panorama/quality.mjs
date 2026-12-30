// Adapt only the output grid. Authored coordinates and samples stay fixed.
export function outputGrid(width,height,hz){
  let level=4,late=0,spare=0,count=0,stable=0
  const size=()=>({
    outputWidth:Math.max(1,Math.round(width*level/4)),
    outputHeight:Math.max(1,Math.round(height*level/4))
  })
  let current=size()
  return {
    get dimensions(){return current},
    observe(elapsed,cost){
      if(elapsed>=1000/hz)late++
      if(cost<(1000/hz)*.82*(level/(level+1))**2)spare++
      if(++count<24)return
      stable=late===0&&spare>=20?stable+1:0
      if(late>=6&&level>2)level--
      if(stable>=4&&level<4){level++;stable=0}
      current=size()
      count=late=spare=0
    }
  }
}
