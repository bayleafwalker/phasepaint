// Derive translation classes once, from verified expanded Blood runs.
// Keep only an integer class and the first covered pixel of each pose.
import {createHash} from 'node:crypto'

export function anchors(program,groups){
  const u=new Uint32Array(program.copyProgram().buffer)
  let at=8+3*u[4]+54*u[6]
  return program.layers.map(({poses})=>{
    const row=[]
    for(let i=0;i<poses;i++){
      const lo=u[at+3+i],hi=u[at+4+i]
      if(lo===hi){row.push(null);continue}
      const origin=u[lo],shape=new Int32Array(3*(hi-lo)/2)
      // Adjacent spans in a row have the same silhouette as one long run.
      let n=0
      for(let j=lo;j<hi;j+=2){
        if(n&&u[j]===u[j-1]&&u[j]%1720)shape[n-1]+=u[j+1]-u[j]
        else{
          shape[n++]=u[j]%1720-origin%1720
          shape[n++]=Math.floor(u[j]/1720)-Math.floor(origin/1720)
          shape[n++]=u[j+1]-u[j]
        }
      }
      const key=createHash('sha256').update(shape.subarray(0,n)).digest('hex')
      if(!groups.has(key))groups.set(key,groups.size)
      row.push([groups.get(key),origin%1720,Math.floor(origin/1720)])
    }
    at=u[at+3+poses]
    return row
  })
}
