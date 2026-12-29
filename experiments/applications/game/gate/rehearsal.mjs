// The author can remove an input or rename its label. Only a reviewed
// edition can assign different behavior to the same physical lamp.
import {compare,merge} from './editions.mjs'

export function rehearse(from,bits,dest,here,selected,retired,names){
  if(![selected,retired].every(n=>Number.isInteger(n)&&n>=0&&n<=3)||
     !Array.isArray(names)||names.length!==2||!names.every(n=>typeof n==='string'&&n.length<=40))
    throw Error('Invalid rehearsal controls')
  const rows=compare(from,bits,dest,here).map(row=>{
    const {target}=row
    const name=names[target.bit-1].trim()||target.name
    const status=retired&target.bit?'retired':!row.compatible?'changed':
      selected&target.bit?'carried':'kept'
    return {...row,name,status}
  })
  const before=here&~retired
  const allowed=rows.reduce((mask,r)=>r.status==='carried'?mask|r.target.bit:mask,0)
  return {rows,before,after:allowed?merge(from,bits,dest,before,allowed):before}
}
