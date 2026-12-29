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

// A prefix of clocks repeats after P samples. Among samples with the
// same two owners, the remaining clocks can only distinguish residue
// classes modulo gcd(P, their joint period). Carry one witness per class.
export function scheduledReveals(program,x,y){
  const clocks=program.schedule.map(([m,s,o])=>{
    const d=BigInt(m),step=BigInt(s),offset=BigInt(o)
    return {period:d/gcd(d,step),mask:0n,at:t=>[Number((t*step+offset)%d),m]}
  })
  let fixed=0n
  program.layers.forEach(({clock},i)=>{
    if(clock===null)fixed|=1n<<BigInt(i)
    else clocks[clock].mask|=1n<<BigInt(i)
  })
  const turns=t=>clocks.map(c=>c.at(t))
  const zero=turns(0n)
  const base=firstTwo(program.stackAtPhases(zero,x,y)&fixed)
  const lcm=(a,b)=>a/gcd(a,b)*b
  const suffix=[1n]
  for(let i=clocks.length-1;i>=0;i--)suffix.unshift(lcm(clocks[i].period,suffix[0]))
  let prefix=1n,states=new Map([[base,{bits:base,time:0n,weight:1n}]])
  let probes=1,work=0
  for(const [i,c] of clocks.entries()){
    const next=lcm(prefix,c.period),stride=gcd(next,suffix[i+1])
    const copies=Number(next/prefix)
    // Refuse to label a partial sample as a full-loop count.
    if(work+states.size*copies>400000||c.period>100000n||probes+Number(c.period)>150000)
      throw RangeError('Timed loop exceeds inspection budget')
    const cache=new Map(),merged=new Map()
    for(const state of states.values()){
      let t=state.time
      for(let j=0;j<copies;j++,t+=prefix){
        const r=t%c.period
        if(!cache.has(r)){
          zero[i]=c.at(r)
          cache.set(r,firstTwo(program.stackAtPhases(zero,x,y)&c.mask))
          probes++
        }
        const bits=firstTwo(state.bits|cache.get(r))
        const key=((t%stride)<<64n)|bits
        if(merged.size>=50000&&!merged.has(key))throw RangeError('Timed loop exceeds inspection budget')
        add(merged,key,state.weight,()=>({bits,time:t}))
        work++
      }
    }
    zero[i]=c.at(0n)
    states=merged;prefix=next
  }
  const pairs=[...states.values()].map(({bits,time,weight})=>{
    const visible=front(bits),under=visible<0?-1:front(bits^(1n<<BigInt(visible)))
    return {visible,under,samples:String(weight),sample:String(time),ratios:turns(time)}
  })
  return {period:String(prefix),probes,work,pairs}
}

// Call after binding a validated take to the source used by the pack.
// A final key is observable even when it has zero elapsed time.
export function takeReveals(program,x,y,take){
  if(take.clocks.length!==program.clockCount||!take.frames.length)throw Error('Missing take or mismatched clocks')
  const runs=[],summary=new Map()
  for(const [index,row] of take.frames.entries()){
    const ms=row[0],end=take.frames[index+1]?.[0]??ms
    if(!Number.isSafeInteger(ms)||(index?ms<=take.frames[index-1][0]:ms!==0)||
      row.length!==1+2*program.clockCount)throw Error('Invalid take timeline')
    const turns=take.clocks.map((_,i)=>[row[1+i*2],row[2+i*2]])
    const mask=firstTwo(program.stackAtPhases(turns,x,y))
    const visible=front(mask),under=visible<0?-1:front(mask^(1n<<BigInt(visible)))
    const prior=runs.at(-1)
    if(!prior||prior.visible!==visible||prior.under!==under)
      runs.push({visible,under,start:ms,end})
    else prior.end=end
    const run=runs.at(-1)
    const pair=summary.get(mask)??{visible,under,visits:0,ms:0,longest:0,witness:ms}
    if(run.start===ms)pair.visits++
    pair.ms+=end-ms
    if(run.end-run.start>pair.longest){pair.longest=run.end-run.start;pair.witness=run.start}
    summary.set(mask,pair)
  }
  return {duration:take.frames.at(-1)[0],runs,pairs:[...summary.values()]}
}

// Compare membership, not synchrony. A performer can pause, reverse or
// choose independent phases. A residue witness need not be the earliest.
export function compareTake(program,x,y,take){
  const observed=takeReveals(program,x,y,take)
  let scheduled
  try{scheduled=scheduledReveals(program,x,y)}
  catch(error){
    if(error instanceof RangeError&&error.message.includes('inspection budget'))
      return {...observed,comparison:null}
    throw error
  }
  const key=p=>p.visible+','+p.under
  const seen=new Map(observed.pairs.map(row=>[key(row),row]))
  const rows=scheduled.pairs.map(p=>({...p,observed:seen.get(key(p))??null}))
  const possible=new Set(rows.map(key))
  const extra=observed.pairs.filter(p=>!possible.has(key(p)))
  const absent=rows.filter(p=>!p.observed)
  let missed=null
  if(absent.length){
    const mask=i=>i<0?0n:1n<<BigInt(i)
    const missing=new Set(absent.map(p=>mask(p.visible)|mask(p.under)))
    const witness=absent.reduce((a,b)=>BigInt(a.sample)<BigInt(b.sample)?a:b)
    missed={sample:witness.sample,ratios:witness.ratios,earliest:false}
    // Bound the extra interactive work even for centuries-long exports.
    const end=Math.min(Number(witness.sample),8192)
    for(let t=0;t<=end;t++){
      const ratios=program.schedule.map(([m,s,o])=>[(t*s+o)%m,m])
      if(missing.has(firstTwo(program.stackAtPhases(ratios,x,y)))){
        missed={sample:String(t),ratios,earliest:true}
        break
      }
    }
  }
  return {...observed,comparison:{period:scheduled.period,rows,extra,missed}}
}
