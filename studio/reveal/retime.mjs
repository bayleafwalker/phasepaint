// Find the nearest integer offset per clock that places the chosen top
// pair on the sample schedule. Only bits down through the second owner
// constrain the answer. A single visible layer also requires empty space below.
export function restorePair(program,x,y,target,minimum=[0,1]) {
  const [num,den]=minimum.map(BigInt)
  if(num<0n||den<=0n||num>den)throw RangeError('Invalid sample fraction')
  const {layers,schedule}=program
  let relevant=(1n<<BigInt(layers.length))-1n
  for(let i=layers.length-1,count=0;i>=0;i--){
    if(target&(1n<<BigInt(i)) && ++count===2){
      relevant&=(-1n<<BigInt(i))
      break
    }
  }
  const axes=schedule.map(([m,s,o])=>({m,s,o,mask:0n}))
  let fixed=0n
  for(const [i,{clock}] of layers.entries()){
    const bit=(1n<<BigInt(i))&relevant
    if(clock===null)fixed|=bit
    else axes[clock].mask|=bit
  }
  const ratios=axes.map(()=>[0,1])
  if((program.stackAtPhases(ratios,x,y)^target)&fixed)return []
  let period=1,work=0
  function divisor(a,b){while(b)[a,b]=[b,a%b];return a}
  const moving=axes.filter(a=>a.mask)
  for(const a of moving){
    const cycle=a.m/divisor(a.m,a.s)
    period=period/divisor(period,cycle)*cycle
    work+=a.m
    if(work>100000||period*moving.length>800000)
      throw RangeError('Crossing search exceeds the inspection budget.')
  }
  for(const [id,a] of axes.entries()){
    if(!a.mask)continue
    a.id=id
    const {m,mask}=a
    const valid=new Uint8Array(m)
    for(let n=0;n<m;n++){
      ratios[id]=[n,m]
      valid[n]=((program.stackAtPhases(ratios,x,y)^target)&mask)===0n
    }
    ratios[id]=[0,1]
    if(!valid.includes(1))return []
    a.valid=valid
    a.runs=[]
    a.histogram=new Int32Array(m)
    for(let i=0;i<m;){
      if(!valid[i]){i++;continue}
      const start=i
      while(valid[i])i++
      a.runs.push([start,i])
    }
  }
  // With the target absent, a sample can be recovered by one edit
  // only when exactly one clock violates the owner constraints.
  for(let t=0;t<period;t++){
    let miss=null
    for(const a of moving){
      if(a.valid[(t*a.s+a.o)%a.m])continue
      if(miss){miss=false;break}
      miss=a
    }
    if(miss===null)return []
    if(miss)miss.histogram[(t*miss.s+miss.o)%miss.m]++
  }
  const choices=[]
  for(const {id,m,s,o,valid,runs,histogram} of moving){
    // Rotate each admissible interval by the negative sample residue.
    // Prefix sums recover exact counts for every possible phase edit.
    const delta=new Int32Array(m+1)
    for(let r=0;r<m;r++){
      const count=histogram[r]
      if(!count)continue
      if((work+=runs.length)>2000000)throw RangeError('Offset search exceeds the inspection budget.')
      for(const [lo,hi] of runs){
        const left=(lo-r+m)%m,right=left+hi-lo
        delta[left]+=count
        if(right<=m)delta[right]-=count
        else{delta[0]+=count;delta[right-m]-=count}
      }
    }
    let count=0,best=null
    for(let i=0;i<m;i++){
      count+=delta[i]
      if(!count||BigInt(count)*den<BigInt(period)*num)continue
      const change=2*i<m?i:i-m
      if(!best||Math.abs(change)<Math.abs(best.change)||
          Math.abs(change)===Math.abs(best.change)&&count>best.count)
        best={id,change,count,period,modulus:m,offset:(o+i)%m}
    }
    if(!best)continue
    for(let t=0;t<period;t++){
      if(moving.every(a=>a.valid[(t*a.s+(a.id===id?best.offset:a.o))%a.m])){
        best.sample=t
        break
      }
    }
    choices.push(best)
  }
  return choices.sort((a,b)=>Math.abs(a.change)*b.modulus-Math.abs(b.change)*a.modulus||a.id-b.id)
}

export function retimeProgram(program,repair){
  const row=program.schedule[repair.id]
  if(!row||row[0]!==repair.modulus||!Number.isInteger(repair.offset)||
      repair.offset<0||repair.offset>=row[0])throw Error('Invalid clock repair')
  const bytes=program.copyProgram()
  // The compiler reduces each clock to a common denominator for its step
  // and start. A repaired offset can cancel a formerly necessary scale.
  const scale=commonFactor(row[0],commonFactor(row[1],repair.offset))
  const header=new DataView(bytes.buffer,bytes.byteOffset)
  ;[row[0],row[1],repair.offset].forEach((value,i)=>
    header.setUint32(4*(8+3*repair.id+i),value/scale,true))
  return bytes
}

function commonFactor(a,b){
  while(b)[a,b]=[b,a%b]
  return a
}

export function adjustedSource(input,repair){
  const source=structuredClone(input)
  const {id,modulus,offset}=repair
  const factor=commonFactor(modulus,offset)
  if(source.drivers[id]?.id!==source.scene.clocks[id]?.id||!source.drivers[id])
    throw Error('Clock assignment changed.')
  source.drivers[id].offset=[offset/factor,modulus/factor]
  return source
}

// Count uninterrupted visits on a circle, joining the tail to the head.
export function circularVisits(length,active){
  let longest=0,shortest=length,total=0,runs=0,lead=0,current=0
  function close(n){
    longest=Math.max(longest,n)
    shortest=Math.min(shortest,n)
    runs++
  }
  for(let i=0;i<length;i++){
    if(active(i)){total++;current++;continue}
    if(i===current)lead=current
    else if(current)close(current)
    current=0
  }
  if(current+lead)close(current+lead)
  return {runs,total,shortest:runs?shortest:0,longest}
}

export function visitSummary(program,x,y,mask,period){
  if(BigInt(period)>1000000n)return null
  let relevant=(1n<<64n)-1n
  for(let i=63,count=0;i>=0;i--){
    if(mask&(1n<<BigInt(i))&&++count===2){relevant=-1n<<BigInt(i);break}
  }
  const n=Number(period),values=program.trace(x,y,0,n)
  return circularVisits(n,i=>((values[2*i]^mask)&relevant)===0n)
}

// Only the adjusted clock can change event membership. Its own period
// covers all event differences, even when the full painting loop is longer.
export function eventShifts(original,updated,id){
  const [m,step]=original.schedule[id]
  const period=m/commonFactor(m,step)
  if(period>1000000)return null
  const a=original.trace(0,0,0,period),b=updated.trace(0,0,0,period)
  const rows=[]
  let changed=0n
  for(let i=1;i<a.length;i+=2)changed|=a[i]^b[i]
  for(let k=0;k<original.eventNames.length;k++){
    const bit=1n<<BigInt(k)
    if(!(bit&changed))continue
    let differences=0,first
    for(let i=0;i<period;i++)if((a[2*i+1]^b[2*i+1])&bit){
      differences++
      first??=i
    }
    rows.push({name:original.eventNames[k],differences,first,active:Boolean(b[2*first+1]&bit)})
  }
  return {period,rows}
}
