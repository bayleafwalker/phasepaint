// Plan at most eight uploads per plate. Split at row boundaries only if
// the unused area pays for the extra calls at the host's measured cost.
export function plan({blocks,columns,rows},width,height,callPixels=32768){
  if(!Number.isSafeInteger(callPixels)||callPixels<0)throw RangeError('Bad call cost')
  const bands=[]
  let left=columns,top=rows,right=0,bottom=0,area=0
  function rect(l,t,r,b){
    const x=l*8,y=t*8
    return [x,y,Math.min(width,r*8)-x,Math.min(height,b*8)-y]
  }
  const step=Math.ceil(rows/8)
  for(let y=0;y<rows;y+=step){
    let l=columns,r=0,t=rows,b=0
    const end=Math.min(rows,y+step)
    for(let v=y;v<end;v++){
      const i=v*columns
      let x=0
      while(x<columns&&!blocks[i+x])x++
      if(x===columns)continue
      l=Math.min(l,x)
      x=columns-1
      while(!blocks[i+x])x--
      r=Math.max(r,x+1)
      t=Math.min(t,v)
      b=v+1
    }
    if(!r)continue
    left=Math.min(left,l)
    right=Math.max(right,r)
    top=Math.min(top,t)
    bottom=b
    const box=rect(l,t,r,b)
    area+=box[2]*box[3]
    bands.push(box)
  }
  if(!right)return []
  const all=rect(left,top,right,bottom)
  return area+(bands.length-1)*callPixels<all[2]*all[3]?bands:[all]
}

// Control for measuring the API cost of exposing all sparse strips.
export function strips({blocks,columns,rows},width,height){
  const boxes=[]
  for(let y=0;y<rows;y++){
    let x=0
    while(x<columns){
      if(!blocks[y*columns+x]){x++;continue}
      const start=x
      while(x<columns&&blocks[y*columns+x])x++
      boxes.push([start*8,y*8,Math.min(width,x*8)-start*8,Math.min(8,height-y*8)])
    }
  }
  return boxes
}
