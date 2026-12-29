// A phase cell is an interval between successive held-pose changes.
// Keep just the front two owners after each clock. No layer introduced
// later can promote a discarded owner into the first two positions.
function gcd(a,b){while(b)[a,b]=[b,a%b];return a}
function front(mask){
  const high=Number(mask>>32n)
  return high?63-Math.clz32(high):31-Math.clz32(Number(mask))
}
function firstTwo(mask){
  if(!mask)return mask
  const bit=1n<<BigInt(front(mask)), remainder=mask^bit
  return remainder?bit|(1n<<BigInt(front(remainder))):bit
}
function partition(counts){
  let period=1n
  for(const size of counts){
    const d=BigInt(size)
    period=period/gcd(period,d)*d
  }
  const ends=new Map([[0n,[0,1]]])
  for(const size of counts)for(let i=1;i<size;i++)
    ends.set(BigInt(i)*period/BigInt(size),[i,size])
  const keys=[...ends.keys()].sort((a,b)=>a<b?-1:a>b?1:0)
  return keys.map((at,i)=>({ratio:ends.get(at),weight:(keys[i+1]??period)-at}))
}
function add(map,key,weight,make){
  const entry=map.get(key)
  if(entry)entry.weight+=weight
  else map.set(key,{weight,...make()})
}

// Return exact volume under independently uniform turns and a reproducible
// phase vector for every possible front / next pair at one pixel.
export function reveals(program,x,y){
  const inputs=Array.from({length:program.clockCount},()=>[0,1])
  const groups=inputs.map(()=>({mask:0n,counts:new Set()}))
  let fixed=0n
  program.layers.forEach(({clock,poses},i)=>{
    const bit=1n<<BigInt(i)
    if(clock===null)fixed|=bit
    else{groups[clock].mask|=bit;groups[clock].counts.add(poses)}
  })
  const atZero=program.stackAtPhases(inputs,x,y)
  let states=new Map([[firstTwo(atZero&fixed),{weight:1n,ratios:[]}]])
  let cells=1n,queries=1,work=0
  for(const [index,group] of groups.entries()){
    const local=new Map(),cuts=partition(group.counts)
    cells*=BigInt(cuts.length)
    for(const {ratio,weight} of cuts){
      inputs[index]=ratio
      const bits=ratio[0]===0?atZero:program.stackAtPhases(inputs,x,y)
      if(ratio[0]!==0)queries++
      add(local,firstTwo(bits&group.mask),weight,()=>({ratio}))
    }
    inputs[index]=[0,1]
    const merged=new Map()
    for(const [a,old] of states)for(const [b,part] of local){
      add(merged,firstTwo(a|b),old.weight*part.weight,()=>({ratios:[...old.ratios,part.ratio]}))
      work++
    }
    states=merged
  }
  const total=[...states.values()].reduce((s,e)=>s+e.weight,0n)
  const pairs=[...states].map(([bits,{weight,ratios}])=>{
    const visible=front(bits),under=visible<0?-1:front(bits^(1n<<BigInt(visible)))
    const divisor=gcd(weight,total)
    return {visible,under,share:[String(weight/divisor),String(total/divisor)],ratios}
  })
  return {x,y,cells:String(cells),queries,work,pairs}
}
