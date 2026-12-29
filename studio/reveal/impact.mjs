// Project each editable cell with its layer. Multiple layers can visit the
// same world pixel. Reconstruct the stack in stroke order at that pixel.
export function strokeImpact(program,sequence,ratios,final){
  const positions=new Map(),kept=[]
  const stackFor=(x,y)=>{
    const key=x+y*program.width
    if(!positions.has(key))positions.set(key,program.stackAtPhases(ratios,x,y))
    return key
  }
  const scores=sequence.rows.map(()=>({immediate:0,visible:0,covered:0,same:0,cancelled:0}))
  const changed=(stack,layer)=>{
    if(stack>>BigInt(layer+1))return 'covered'
    const below=stack&((1n<<BigInt(layer))-1n)
    const ink=below===0n?0:below.toString(2).length
    return program.palette[ink]===program.palette[layer+1]?'same':'visible'
  }
  for(const [i,{layer,cells}] of sequence.rows.entries()){
    const {clock,poses}=program.layers[layer]
    const [n,d]=clock===null?[0,1]:ratios[clock]
    const [dx,dy]=sequence.paths[layer][Number(BigInt(n)*BigInt(poses)/BigInt(d))]
    const bit=1n<<BigInt(layer)
    for(const [x,y,keep] of cells){
      const key=stackFor(x+dx,y+dy)
      const stack=positions.get(key)
      if(changed(stack,layer)==='visible')scores[i].immediate++
      positions.set(key,stack^bit)
      if(keep)kept.push([i,key,layer])
      else scores[i].cancelled++
    }
  }
  for(const [key,mask] of positions){
    if(final.stackAtPhases(ratios,key%program.width,Math.floor(key/program.width))!==mask)
      throw Error('Brush projection differs from compiled ink')
  }
  for(const [i,key,layer] of kept)scores[i][changed(positions.get(key),layer)]++
  return scores
}
